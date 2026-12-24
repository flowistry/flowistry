import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  apiBaseUrl,
  type AgentManagerActiveRun, type AgentManagerClaimResponse, type AgentManagerHeartbeat,
  type AgentManagerInfo, type AgentManagerRegisterResponse,
} from "@flowistry/core";
import type { ManagerConfig } from "./config.js";

export class ManagerApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "ManagerApiError";
  }
}

export interface ManagerCredential {
  serverUrl: string;
  pool: string;
  name: string;
  managerId: string;
  token: string;
}

export interface AgentApiOptions {
  serverUrl: string;
  token: string;
  timeoutMs?: number;
}

/** Outbound HTTP control client for one Agent Manager (persistent long-poll/WebSocket can replace polling later). */
export class AgentApi {
  private readonly base: string;
  private readonly token: string;
  private readonly timeoutMs: number;

  constructor(options: AgentApiOptions) {
    this.base = `${apiBaseUrl(options.serverUrl)}/agents`;
    this.token = options.token;
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  private async request<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (auth) headers.authorization = `Bearer ${this.token}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${this.base}${path}`, {
        method,
        headers,
        signal: controller.signal,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const text = await res.text();
      if (!res.ok) {
        let message = text.trim();
        try {
          const parsed = JSON.parse(text) as { error?: unknown };
          if (typeof parsed.error === "string") message = parsed.error;
        } catch { /* raw body */ }
        throw new ManagerApiError(res.status, message || `Request failed (${res.status})`);
      }
      return (text === "" ? undefined : JSON.parse(text)) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  register(body: Record<string, unknown>): Promise<AgentManagerRegisterResponse> {
    return this.request("POST", "/register", body, false);
  }

  heartbeat(payload: AgentManagerHeartbeat): Promise<{ ok: true; status: string; draining: boolean; manager: AgentManagerInfo }> {
    return this.request("POST", "/managers/heartbeat", payload);
  }

  claim(runnerId: string): Promise<AgentManagerClaimResponse> {
    return this.request("POST", "/managers/jobs/claim", { runnerId });
  }

  runnerExited(runnerId: string, runId: string | null, exitCode: number | null): Promise<{ ok: true; interrupted: boolean }> {
    return this.request("POST", "/managers/runner-exited", { runnerId, runId, exitCode });
  }

  listJobs(): Promise<{ jobs: AgentManagerActiveRun[] }> {
    return this.request("GET", "/managers/jobs");
  }
}

export function credentialPath(stateDir: string): string {
  return join(stateDir, "manager.json");
}

export async function loadCredential(stateDir: string): Promise<ManagerCredential | null> {
  try {
    const text = await readFile(credentialPath(stateDir), "utf8");
    const parsed = JSON.parse(text) as Partial<ManagerCredential>;
    if (typeof parsed.serverUrl !== "string" || typeof parsed.pool !== "string"
      || typeof parsed.name !== "string" || typeof parsed.managerId !== "string" || typeof parsed.token !== "string") return null;
    return {
      serverUrl: parsed.serverUrl, pool: parsed.pool, name: parsed.name,
      managerId: parsed.managerId, token: parsed.token,
    };
  } catch {
    return null;
  }
}

export async function saveCredential(stateDir: string, credential: ManagerCredential): Promise<void> {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const path = credentialPath(stateDir);
  await writeFile(path, `${JSON.stringify(credential, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  await chmod(path, 0o600).catch(() => undefined);
}

export interface ManagerInitialMetadata {
  version: string;
  maxRunners: number;
  minIdleRunners: number;
  capabilities: string[];
  runnerImage: string;
  runnerImageDigest: string | null;
  resources: Record<string, unknown>;
}

export async function ensureManagerCredential(
  config: ManagerConfig,
  metadata: ManagerInitialMetadata,
  log: (message: string) => void = console.log,
): Promise<{ credential: ManagerCredential; api: AgentApi; manager: AgentManagerInfo }> {
  const heartbeat: AgentManagerHeartbeat = {
    version: metadata.version,
    status: "healthy",
    maxRunners: metadata.maxRunners,
    minIdleRunners: metadata.minIdleRunners,
    capabilities: metadata.capabilities,
    runnerImage: metadata.runnerImage,
    runnerImageDigest: metadata.runnerImageDigest,
    resources: metadata.resources,
  };

  async function useToken(token: string, managerIdHint?: string): Promise<{ credential: ManagerCredential; api: AgentApi; manager: AgentManagerInfo } | null> {
    const api = new AgentApi({ serverUrl: config.serverUrl, token, timeoutMs: config.requestTimeoutMs });
    try {
      const response = await api.heartbeat(heartbeat);
      const credential: ManagerCredential = {
        serverUrl: config.serverUrl, pool: config.pool, name: config.name,
        managerId: response.manager.id, token,
      };
      await saveCredential(config.stateDir, credential);
      return { credential, api, manager: response.manager };
    } catch (err) {
      if (err instanceof ManagerApiError && (err.status === 401 || err.status === 403)) {
        if (managerIdHint !== undefined) log(`Stored manager credential was rejected (${err.status}); attempting enrollment.`);
        return null;
      }
      throw err;
    }
  }

  async function enroll(): Promise<{ credential: ManagerCredential; api: AgentApi; manager: AgentManagerInfo }> {
    if (config.enrollmentToken === undefined || config.enrollmentToken === "") {
      throw new Error("No manager credential is stored and AGENT_ENROLLMENT_TOKEN is not set. Generate an enrollment token in Flowistry Settings → Agent Pools.");
    }
    const response = await new AgentApi({ serverUrl: config.serverUrl, token: "", timeoutMs: config.requestTimeoutMs })
      .register({
        name: config.name,
        pool: config.pool,
        enrollmentToken: config.enrollmentToken,
        ...heartbeat,
      });
    const credential: ManagerCredential = {
      serverUrl: config.serverUrl, pool: config.pool, name: config.name,
      managerId: response.manager.id, token: response.managerToken,
    };
    await saveCredential(config.stateDir, credential);
    const api = new AgentApi({ serverUrl: config.serverUrl, token: response.managerToken, timeoutMs: config.requestTimeoutMs });
    return { credential, api, manager: response.manager };
  }

  const stored = await loadCredential(config.stateDir);
  if (stored !== null && stored.serverUrl === config.serverUrl && stored.pool === config.pool && stored.name === config.name) {
    const reused = await useToken(stored.token, stored.managerId);
    if (reused !== null) return reused;
  }
  if (config.envManagerToken !== undefined && config.envManagerToken !== "") {
    const fromEnv = await useToken(config.envManagerToken);
    if (fromEnv !== null) return fromEnv;
  }
  return enroll();
}
