import { resolve } from "node:path";
import { hostname } from "node:os";

export const AGENT_MANAGER_VERSION = process.env.AGENT_MANAGER_VERSION?.trim() || "1.0.0";

export interface ManagerConfig {
  serverUrl: string;
  runnerServerUrl: string;
  name: string;
  pool: string;
  enrollmentToken: string | undefined;
  envManagerToken: string | undefined;
  stateDir: string;
  handoffDir: string;
  handoffHostDir: string;
  workspacesDir: string;
  workspacesHostDir: string;
  dindDir: string;
  dindHostDir: string;
  maxRunners: number;
  minIdleRunners: number;
  runnerImage: string;
  runnerCpus: string;
  runnerMemory: string;
  runnerMemoryMb: number;
  allowDind: boolean;
  dindImage: string;
  /** Extra dockerd flags for the DinD sidecar (e.g. rootless-Podman compatibility flags). */
  dindArgs: string[];
  /** Network for the DinD sidecar; undefined lets the container runtime choose its default. */
  dindNetwork: string | undefined;
  containerCli: string;
  runnerNetwork: string | undefined;
  runnerPull: boolean;
  heartbeatIntervalMs: number;
  pollIntervalMs: number;
  requestTimeoutMs: number;
  runnerStartTimeoutMs: number;
  shutdownGraceSeconds: number;
}

function intEnv(name: string, fallback: number, min = 0): number {
  const raw = process.env[name]?.trim();
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return Math.floor(parsed);
}

function boolEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim()?.toLowerCase();
  if (raw === undefined || raw === "") return fallback;
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

export function parseMemoryMb(raw: string): number {
  const text = raw.trim().toLowerCase();
  const match = /^(\d+(?:\.\d+)?)\s*([kmgt]?)(?:i?b)?$/.exec(text);
  if (match === null) return 1024;
  const value = Number(match[1]);
  const unit = match[2] ?? "";
  const multiplier = unit === "g" ? 1024 : unit === "t" ? 1024 * 1024 : unit === "k" ? 1 / 1024 : 1;
  return Math.max(64, Math.round(value * multiplier));
}

export function loadManagerConfig(): ManagerConfig {
  const serverUrl = process.env.FLOWISTRY_SERVER_URL?.trim();
  if (serverUrl === undefined || serverUrl === "") {
    throw new Error("FLOWISTRY_SERVER_URL is required (for example https://flowistry.example.com).");
  }
  const baseState = resolve(process.env.STATE_DIR?.trim() || "/var/lib/flowistry/agent-manager");
  const handoffDir = resolve(process.env.HANDOFF_DIR?.trim() || `${baseState}/handoffs`);
  const workspacesDir = resolve(process.env.WORKSPACES_DIR?.trim() || `${baseState}/workspaces`);
  const dindDir = resolve(process.env.DIND_SOCKET_DIR?.trim() || `${baseState}/dind`);
  const runnerMemory = process.env.RUNNER_MEMORY?.trim() || "4g";
  const maxRunners = Math.max(1, intEnv("MAX_RUNNERS", 2, 1));
  const minIdle = Math.min(maxRunners, intEnv("MIN_IDLE_RUNNERS", 1, 0));
  return {
    serverUrl,
    runnerServerUrl: process.env.RUNNER_SERVER_URL?.trim() || serverUrl,
    name: process.env.AGENT_NAME?.trim() || hostname(),
    pool: process.env.AGENT_POOL?.trim() || "default",
    enrollmentToken: process.env.AGENT_ENROLLMENT_TOKEN?.trim() || undefined,
    envManagerToken: process.env.AGENT_MANAGER_TOKEN?.trim() || undefined,
    stateDir: baseState,
    handoffDir,
    handoffHostDir: process.env.HANDOFF_HOST_DIR?.trim() || handoffDir,
    workspacesDir,
    workspacesHostDir: process.env.WORKSPACES_HOST_DIR?.trim() || workspacesDir,
    dindDir,
    dindHostDir: process.env.DIND_SOCKET_HOST_DIR?.trim() || dindDir,
    maxRunners,
    minIdleRunners: minIdle,
    runnerImage: process.env.RUNNER_IMAGE?.trim() || "flowistry/runner:1.0",
    runnerCpus: process.env.RUNNER_CPUS?.trim() || "2",
    runnerMemory,
    runnerMemoryMb: parseMemoryMb(runnerMemory),
    allowDind: boolEnv("ALLOW_DIND", false),
    dindImage: process.env.DIND_IMAGE?.trim() || "docker:dind",
    dindArgs: (process.env.DIND_ARGS?.trim() ?? "").split(/\s+/).filter(arg => arg !== ""),
    dindNetwork: process.env.DIND_NETWORK === undefined
      ? (process.env.RUNNER_NETWORK?.trim() || undefined)
      : (process.env.DIND_NETWORK.trim() === "" || process.env.DIND_NETWORK.trim().toLowerCase() === "default"
        ? undefined : process.env.DIND_NETWORK.trim()),
    containerCli: process.env.CONTAINER_CLI?.trim() || "docker",
    runnerNetwork: process.env.RUNNER_NETWORK?.trim() || undefined,
    runnerPull: boolEnv("RUNNER_PULL", true),
    heartbeatIntervalMs: Math.max(1, intEnv("HEARTBEAT_INTERVAL_SECONDS", 15, 1)) * 1000,
    pollIntervalMs: Math.max(250, intEnv("POLL_INTERVAL_MS", 1000, 250)),
    requestTimeoutMs: Math.max(5_000, intEnv("REQUEST_TIMEOUT_MS", 30_000, 5_000)),
    runnerStartTimeoutMs: Math.max(10_000, intEnv("RUNNER_START_TIMEOUT_SECONDS", 60, 10)) * 1000,
    shutdownGraceSeconds: intEnv("SHUTDOWN_GRACE_SECONDS", 30, 0),
  };
}
