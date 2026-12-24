import { execFile } from "node:child_process";
import { access, chmod, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { ManagerConfig } from "./config.js";

export interface RunnerResources {
  managerId: string;
  runnerId: string;
  containerName: string;
  sidecarName: string;
  workspaceDir: string;
  workspaceHostDir: string;
  dindDir: string;
  dindHostDir: string;
  handoffDir: string;
  handoffHostDir: string;
  socketPath: string;
}

export interface ContainerState {
  status: string;
  exitCode: number | null;
}

export interface ManagedContainerInfo extends ContainerState {
  name: string;
  labels: Record<string, string>;
}

interface CliResult { stdout: string; stderr: string; code: number }

function containerNameFor(managerId: string, runnerId: string): string {
  const safeRunner = runnerId.replace(/[^a-zA-Z0-9_.-]/g, "-").slice(0, 28);
  return `flowistry-runner-${managerId.slice(0, 8)}-${safeRunner}`;
}

export function runnerResources(config: ManagerConfig, managerId: string, runnerId: string): RunnerResources {
  const containerName = containerNameFor(managerId, runnerId);
  return {
    managerId,
    runnerId,
    containerName,
    sidecarName: `${containerName}-dind`,
    workspaceDir: join(config.workspacesDir, runnerId),
    workspaceHostDir: join(config.workspacesHostDir, runnerId),
    dindDir: join(config.dindDir, runnerId),
    dindHostDir: join(config.dindHostDir, runnerId),
    handoffDir: join(config.handoffDir, runnerId),
    handoffHostDir: join(config.handoffHostDir, runnerId),
    socketPath: join(config.handoffDir, runnerId, "runner.sock"),
  };
}

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

export class DockerService {
  imageDigest: string | null = null;

  constructor(
    private readonly config: ManagerConfig,
    private readonly log: (message: string) => void = console.log,
  ) {}

  private cli(args: string[], timeoutMs = 30_000, maxBuffer = 16 * 1024 * 1024): Promise<CliResult> {
    return new Promise((resolve, reject) => {
      execFile(this.config.containerCli, args, {
        timeout: timeoutMs,
        maxBuffer,
        encoding: "utf8",
        windowsHide: true,
        env: process.env,
      }, (err, stdout, stderr) => {
        const io = err as (NodeJS.ErrnoException & { killed?: boolean }) | null;
        if (io !== null && typeof io.code === "number") {
          resolve({ stdout: String(stdout), stderr: String(stderr), code: io.code });
          return;
        }
        if (io !== null) {
          if (io.killed === true) { reject(new Error(`${this.config.containerCli} ${args[0]} timed out.`)); return; }
          reject(new Error(`${this.config.containerCli} ${args[0] ?? ""} failed: ${String(stderr).trim() || io.message}`));
          return;
        }
        resolve({ stdout: String(stdout), stderr: String(stderr), code: 0 });
      });
    });
  }

  private async requireOk(args: string[], what: string, timeoutMs = 60_000): Promise<string> {
    const result = await this.cli(args, timeoutMs);
    if (result.code !== 0) throw new Error(`${what}: ${result.stderr.trim() || result.stdout.trim() || `exit ${result.code}`}`);
    return result.stdout;
  }

  async initialize(): Promise<void> {
    await mkdir(this.config.handoffDir, { recursive: true, mode: 0o777 });
    await mkdir(this.config.workspacesDir, { recursive: true, mode: 0o777 });
    await mkdir(this.config.dindDir, { recursive: true, mode: 0o777 });
    await mkdir(this.config.stateDir, { recursive: true, mode: 0o700 });
    try {
      await this.requireOk(["info"], `${this.config.containerCli} daemon is not reachable`, 20_000);
    } catch (err) {
      throw new Error(`Container runtime unavailable (${this.config.containerCli}): ${err instanceof Error ? err.message : String(err)}`);
    }
    if (this.config.runnerPull) {
      this.log(`Pulling runner image ${this.config.runnerImage}…`);
      const pull = await this.cli(["pull", this.config.runnerImage], 600_000);
      if (pull.code !== 0) {
        this.log(`Warning: could not pull ${this.config.runnerImage}: ${pull.stderr.trim() || `exit ${pull.code}`}. Trying the local image.`);
      }
    }
    this.imageDigest = await this.resolveImageDigest(this.config.runnerImage);
    this.log(`Runner image ready: ${this.config.runnerImage} (${this.imageDigest ?? "local"})`);
  }

  private async resolveImageDigest(image: string): Promise<string | null> {
    const inspect = await this.cli(["image", "inspect", image], 30_000);
    if (inspect.code !== 0) throw new Error(`Runner image “${image}” was not found. Build/pull it first (RUNNER_IMAGE).`);
    try {
      const parsed = JSON.parse(inspect.stdout) as {
        RepoDigests?: string[]; Digest?: string; Id?: string;
      }[];
      const first = parsed[0];
      if (first === undefined) return null;
      const repoDigest = first.RepoDigests?.[0];
      const match = repoDigest?.match(/sha256:[0-9a-f]{64}/i)
        ?? first.Digest?.match(/sha256:[0-9a-f]{64}/i)
        ?? first.Id?.match(/sha256:[0-9a-f]{64}/i);
      if (match !== null && match !== undefined) return match[0].toLowerCase();
      return first.Digest ?? first.Id ?? repoDigest ?? null;
    } catch {
      return null;
    }
  }

  private async ensureDir(path: string): Promise<void> {
    await mkdir(path, { recursive: true });
    await chmod(path, 0o777).catch(() => undefined);
  }

  async createRunner(resources: RunnerResources): Promise<void> {
    await this.ensureDir(resources.workspaceDir);
    await this.ensureDir(resources.dindDir);
    await this.ensureDir(resources.handoffDir);
    const args = [
      "run", "-d",
      "--name", resources.containerName,
      "--label", "managed-by=agent-manager",
      "--label", `manager-id=${resources.managerId}`,
      "--label", `runner-id=${resources.runnerId}`,
      "--label", `pool=${this.config.pool}`,
      "--label", "flowistry-kind=runner",
      "--memory", this.config.runnerMemory,
      "--cpus", this.config.runnerCpus,
      "--pids-limit", "2048",
      "--security-opt", "no-new-privileges",
      "--cap-drop", "ALL",
      "--volume", `${resources.workspaceHostDir}:/workspace:rw`,
      "--volume", `${resources.dindHostDir}:/run/dind:rw`,
      "--volume", `${resources.handoffHostDir}:/run/flowistry/handoff:rw`,
      "--env", "RUNNER_SOCKET=/run/flowistry/handoff/runner.sock",
      "--env", "FLOWISTRY_WORKSPACE_DIR=/workspace",
      "--env", "DOCKER_HOST=unix:///run/dind/docker.sock",
      ...(this.config.runnerNetwork !== undefined ? ["--network", this.config.runnerNetwork] : []),
      this.config.runnerImage,
    ];
    const result = await this.cli(args, 120_000);
    if (result.code !== 0) {
      throw new Error(`Could not create runner container: ${result.stderr.trim() || result.stdout.trim() || `exit ${result.code}`}`);
    }
  }

  async startDind(resources: RunnerResources): Promise<void> {
    await this.ensureDir(resources.workspaceDir);
    await this.ensureDir(resources.dindDir);
    await this.ensureDir(resources.handoffDir);
    const args = [
      "run", "-d", "--rm",
      // docker:dind declares VOLUME /var/lib/docker. Keep the job's Docker data
      // in the disposable container layer on Podman, including podman-remote.
      ...(this.config.containerCli.includes("podman") ? ["--image-volume=ignore"] : []),
      "--name", resources.sidecarName,
      "--privileged",
      "--label", "managed-by=agent-manager",
      "--label", `manager-id=${resources.managerId}`,
      "--label", `runner-id=${resources.runnerId}`,
      "--label", `pool=${this.config.pool}`,
      "--label", "flowistry-kind=dind",
      "--volume", `${resources.dindHostDir}:/run/dind:rw`,
      "--volume", `${resources.workspaceHostDir}:/workspace:rw`,
      ...(this.config.dindNetwork !== undefined ? ["--network", this.config.dindNetwork] : []),
      this.config.dindImage,
      "dockerd", "--host=unix:///run/dind/docker.sock",
      ...this.config.dindArgs,
    ];
    const result = await this.cli(args, 180_000);
    if (result.code !== 0) {
      throw new Error(`Could not start DinD sidecar: ${result.stderr.trim() || result.stdout.trim() || `exit ${result.code}`}`);
    }
    const socket = join(resources.dindDir, "docker.sock");
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      try {
        await access(socket);
        await chmod(socket, 0o666).catch(() => undefined);
        return;
      } catch {
        const state = await this.getContainerState(resources.sidecarName);
        if (state !== null && state.status !== "running" && state.status !== "created" && state.status !== "starting") {
          throw new Error(`DinD sidecar exited before exposing its socket (status ${state.status}).`);
        }
        await sleep(250);
      }
    }
    throw new Error("DinD sidecar did not expose its socket in time.");
  }

  private async inspect(name: string): Promise<(ManagedContainerInfo & { raw: unknown }) | null> {
    const result = await this.cli(["container", "inspect", name], 20_000);
    if (result.code !== 0) return null;
    try {
      const parsed = JSON.parse(result.stdout) as Record<string, unknown>[];
      const info = parsed[0];
      if (info === undefined) return null;
      const state = (info.State ?? {}) as { Status?: unknown; ExitCode?: unknown };
      const config = (info.Config ?? {}) as { Labels?: Record<string, string> };
      const labels = (config.Labels ?? (info.Labels as Record<string, string> | undefined) ?? {});
      return {
        name: typeof info.Name === "string" ? info.Name.replace(/^\//, "") : name,
        status: typeof state.Status === "string" ? state.Status : "unknown",
        exitCode: typeof state.ExitCode === "number" ? state.ExitCode : null,
        labels: Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, String(v)])),
        raw: info,
      };
    } catch {
      return null;
    }
  }

  async getContainerState(name: string): Promise<ContainerState | null> {
    const info = await this.inspect(name);
    return info === null ? null : { status: info.status, exitCode: info.exitCode };
  }

  async listManagedContainers(managerId: string): Promise<ManagedContainerInfo[]> {
    const result = await this.cli([
      "ps", "-a",
      "--filter", "label=managed-by=agent-manager",
      "--filter", `label=manager-id=${managerId}`,
      "--format", "{{.Names}}",
    ], 30_000);
    if (result.code !== 0) throw new Error(`Could not list managed containers: ${result.stderr.trim() || `exit ${result.code}`}`);
    const names = result.stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const infos: ManagedContainerInfo[] = [];
    for (const name of names) {
      const info = await this.inspect(name);
      if (info !== null) {
        const { raw: _raw, ...summary } = info;
        infos.push(summary);
      }
    }
    return infos;
  }

  async removeContainer(name: string): Promise<void> {
    // Also remove anonymous volumes on Docker and for sidecars from older
    // releases. Explicit bind mounts and named volumes are left alone.
    const args = ["rm", "-f", "--volumes", name];
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const result = await this.cli(args, 120_000);
        if (result.code === 0) return;
        const detail = result.stderr.trim() || result.stdout.trim();
        // Non-Docker jobs have no sidecar, and --rm can win the race.
        if (/no such container|no container with (?:name|id)/i.test(detail)) return;
        throw new Error(detail || `exit ${result.code}`);
      } catch (err) {
        this.log(`Container cleanup failed for ${name} (attempt ${attempt}/2): ${err instanceof Error ? err.message : String(err)}`);
        if (attempt === 1) await sleep(500);
      }
    }
  }

  async removeRunnerDirectories(resources: RunnerResources): Promise<void> {
    await Promise.all([
      rm(resources.workspaceDir, { recursive: true, force: true }).catch(() => undefined),
      rm(resources.dindDir, { recursive: true, force: true }).catch(() => undefined),
      rm(resources.handoffDir, { recursive: true, force: true }).catch(() => undefined),
    ]);
  }

  async destroyRunner(resources: RunnerResources): Promise<void> {
    await this.removeContainer(resources.sidecarName);
    await this.removeContainer(resources.containerName);
    await this.removeRunnerDirectories(resources);
  }
}
