import { randomUUID } from "node:crypto";
import type { AgentManagerActiveRun, AgentManagerHeartbeat, AgentManagerJobAssignment, AgentRunnerInfo, JobSpec } from "@flowistry/core";
import { AGENT_MANAGER_VERSION, type ManagerConfig } from "./config.js";
import { reconcileManagedContainers } from "./cleanup.js";
import { DockerService, runnerResources, type RunnerResources } from "./docker-service.js";
import { handoffJob, queryRunnerStatus } from "./handoff.js";
import type { AgentApi, ManagerCredential } from "./registration.js";
import { canAdmitRunner, snapshotResources, type ResourceSnapshot } from "./resource-monitor.js";

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

type RunnerState = "starting" | "ready" | "busy";

interface ManagedRunner {
  resources: RunnerResources;
  state: RunnerState;
  runId?: string;
  adopted?: boolean;
  createdAt: number;
}

export class RunnerPool {
  private readonly runners = new Map<string, ManagedRunner>();
  private readonly localDraining = { value: false };
  private remoteDraining = false;
  private tickBusy = false;
  private stopped = false;
  private pollTimer: NodeJS.Timeout | undefined;
  private heartbeatTimer: NodeJS.Timeout | undefined;
  private heartbeatBusy = false;
  private lastResources: ResourceSnapshot | null = null;

  constructor(
    private readonly config: ManagerConfig,
    private readonly docker: DockerService,
    private readonly api: AgentApi,
    private readonly credential: ManagerCredential,
    private readonly log: (message: string) => void = console.log,
  ) {}

  get managerId(): string { return this.credential.managerId; }

  private capabilities(): string[] {
    const isPodman = this.config.containerCli.includes("podman");
    return [process.platform, process.arch, "docker", ...(isPodman ? ["podman"] : []), ...(this.config.allowDind ? ["dind"] : [])];
  }

  private counts() {
    let ready = 0;
    let busy = 0;
    let starting = 0;
    for (const runner of this.runners.values()) {
      if (runner.state === "ready") ready += 1;
      else if (runner.state === "busy") busy += 1;
      else starting += 1;
    }
    return { ready, busy, starting, total: this.runners.size, idle: ready + starting };
  }

  private runnerInfos(): AgentRunnerInfo[] {
    return [...this.runners.values()]
      .map(runner => ({
        runnerId: runner.resources.runnerId,
        status: runner.state,
        runId: runner.state === "busy" ? runner.runId ?? null : null,
        createdAt: new Date(runner.createdAt).toISOString(),
      }))
      .sort((a, b) => a.createdAt !== null && b.createdAt !== null
        ? a.createdAt.localeCompare(b.createdAt) : a.runnerId.localeCompare(b.runnerId));
  }

  private async heartbeatPayload(): Promise<AgentManagerHeartbeat> {
    const resources = await snapshotResources();
    this.lastResources = resources;
    const counts = this.counts();
    const draining = this.localDraining.value || this.remoteDraining;
    return {
      version: AGENT_MANAGER_VERSION,
      status: draining ? "draining" : "healthy",
      maxRunners: this.config.maxRunners,
      minIdleRunners: this.config.minIdleRunners,
      readyRunners: counts.ready,
      busyRunners: counts.busy,
      startingRunners: counts.starting,
      capabilities: this.capabilities(),
      runnerImage: this.config.runnerImage,
      runnerImageDigest: this.docker.imageDigest,
      resources: resources as unknown as Record<string, unknown>,
      runners: this.runnerInfos(),
    };
  }

  async sendHeartbeat(): Promise<void> {
    if (this.heartbeatBusy) return;
    this.heartbeatBusy = true;
    try {
      const response = await this.api.heartbeat(await this.heartbeatPayload());
      if (!this.localDraining.value) this.remoteDraining = response.draining;
    } catch (err) {
      this.log(`Agent Manager heartbeat failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.heartbeatBusy = false;
    }
  }

  async start(): Promise<void> {
    // Reconcile before creating new containers so old labels/dirs are adopted or cleaned once.
    const reconciled = await reconcileManagedContainers(this.docker, this.config, this.api, this.managerId, this.log);
    for (const adopted of reconciled.adopted) {
      this.runners.set(adopted.resources.runnerId, {
        resources: adopted.resources,
        state: "busy",
        runId: adopted.runId,
        adopted: true,
        createdAt: Date.now(),
      });
    }
    await this.sendHeartbeat();
    this.heartbeatTimer = setInterval(() => { void this.sendHeartbeat(); }, this.config.heartbeatIntervalMs);
    this.pollTimer = setInterval(() => { void this.tick(); }, this.config.pollIntervalMs);
    void this.tick();
  }

  private draining(): boolean {
    return this.localDraining.value || this.remoteDraining;
  }

  private async tick(): Promise<void> {
    if (this.tickBusy || this.stopped) return;
    this.tickBusy = true;
    try {
      await this.refreshRunners();
      if (this.draining()) {
        await this.removeIdleRunners();
        return;
      }
      await this.claimAvailableJobs();
      await this.replenishIdle();
    } catch (err) {
      this.log(`Agent Manager tick failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.tickBusy = false;
    }
  }

  private async refreshRunners(): Promise<void> {
    for (const [runnerId, runner] of [...this.runners.entries()]) {
      const state = await this.docker.getContainerState(runner.resources.containerName);
      if (state === null || state.status !== "running") {
        if (runner.state === "busy" && runner.runId !== undefined) {
          this.log(`Runner ${runnerId} exited (${state?.status ?? "missing"}); reporting run ${runner.runId}.`);
          await this.api.runnerExited(runnerId, runner.runId, state?.exitCode ?? null).catch(err => {
            this.log(`Could not report exited runner ${runnerId}: ${err instanceof Error ? err.message : String(err)}`);
          });
        } else if (state !== null) {
          this.log(`Idle runner ${runnerId} stopped unexpectedly (${state.status}).`);
        }
        await this.docker.destroyRunner(runner.resources).catch(() => undefined);
        this.runners.delete(runnerId);
        continue;
      }
      if (runner.state === "starting" || runner.state === "ready") {
        const socketState = await queryRunnerStatus(runner.resources.socketPath, 750);
        if (socketState === "ready") {
          if (runner.state !== "ready") this.log(`Runner ${runnerId} is ready.`);
          runner.state = "ready";
        } else if (runner.state === "starting" && Date.now() - runner.createdAt > this.config.runnerStartTimeoutMs) {
          this.log(`Runner ${runnerId} did not become ready within ${Math.round(this.config.runnerStartTimeoutMs / 1000)}s; replacing it.`);
          await this.docker.destroyRunner(runner.resources).catch(() => undefined);
          this.runners.delete(runnerId);
        } else if (socketState === "running") {
          // A pre-handoff runner unexpectedly running means it already accepted a job; let the
          // next inspection report its exit rather than handing it a second job.
          runner.state = "busy";
        }
      }
    }
  }

  private async createIdleRunner(): Promise<ManagedRunner | null> {
    const resourcesSnapshot = this.lastResources ?? await snapshotResources();
    if (!canAdmitRunner(this.config, { totalRunners: this.runners.size, maxRunners: this.config.maxRunners }, resourcesSnapshot)) {
      return null;
    }
    const runnerId = `r-${randomUUID()}`;
    const resources = runnerResources(this.config, this.managerId, runnerId);
    await this.docker.createRunner(resources).catch(async err => {
      await this.docker.removeRunnerDirectories(resources).catch(() => undefined);
      throw err;
    });
    const runner: ManagedRunner = { resources, state: "starting", createdAt: Date.now() };
    this.runners.set(runnerId, runner);
    this.log(`Started idle runner ${runnerId} (${resources.containerName}).`);
    return runner;
  }

  private buildJobSpec(resources: RunnerResources, assignment: AgentManagerJobAssignment): JobSpec {
    const cpus = Number.parseFloat(this.config.runnerCpus);
    return {
      runId: assignment.runId,
      projectId: assignment.projectId,
      pipelineId: assignment.pipelineId,
      runNumber: assignment.runNumber,
      serverUrl: this.config.runnerServerUrl,
      leaseToken: assignment.leaseToken,
      leaseTtlSeconds: assignment.leaseTtlSeconds,
      requiresDind: assignment.requiresDind,
      runnerId: resources.runnerId,
      runnerImageDigest: assignment.runnerImageDigest ?? this.docker.imageDigest,
      limits: assignment.limits,
      resources: {
        memoryMb: this.config.runnerMemoryMb,
        cpus: Number.isFinite(cpus) && cpus > 0 ? cpus : 1,
      },
    };
  }

  private async startAssignment(runner: ManagedRunner, assignment: AgentManagerJobAssignment): Promise<void> {
    try {
      if (assignment.requiresDind) {
        if (!this.config.allowDind) throw new Error("Job requires DinD but ALLOW_DIND is disabled on this Agent Manager.");
        await this.docker.startDind(runner.resources);
      }
      await handoffJob(runner.resources.socketPath, this.buildJobSpec(runner.resources, assignment));
      runner.state = "busy";
      runner.runId = assignment.runId;
      this.log(`Runner ${runner.resources.runnerId} accepted run ${assignment.runId}.`);
    } catch (err) {
      this.log(`Could not assign run ${assignment.runId} to runner ${runner.resources.runnerId}: ${err instanceof Error ? err.message : String(err)}`);
      await this.api.runnerExited(runner.resources.runnerId, assignment.runId, null).catch(() => undefined);
      this.runners.delete(runner.resources.runnerId);
      await this.docker.destroyRunner(runner.resources).catch(() => undefined);
    }
  }

  private async claimAvailableJobs(): Promise<void> {
    for (let guard = 0; guard < this.config.maxRunners + 1; guard += 1) {
      const ready = [...this.runners.values()].find(runner => runner.state === "ready");
      if (ready !== undefined) {
        let assignment: AgentManagerJobAssignment | null;
        try {
          assignment = (await this.api.claim(ready.resources.runnerId)).assignment;
        } catch (err) {
          this.log(`Could not claim a job: ${err instanceof Error ? err.message : String(err)}`);
          return;
        }
        if (assignment === null) return;
        ready.state = "busy";
        ready.runId = assignment.runId;
        await this.startAssignment(ready, assignment);
        continue;
      }
      // No warm runner: claim with a fresh runner id only when we have capacity to start one.
      if (this.runners.size >= this.config.maxRunners) return;
      const resourcesSnapshot = this.lastResources ?? await snapshotResources();
      if (!canAdmitRunner(this.config, { totalRunners: this.runners.size, maxRunners: this.config.maxRunners }, resourcesSnapshot)) return;
      const runnerId = `r-${randomUUID()}`;
      let assignment: AgentManagerJobAssignment | null;
      try {
        assignment = (await this.api.claim(runnerId)).assignment;
      } catch (err) {
        this.log(`Could not claim a job: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }
      if (assignment === null) return;
      const resources = runnerResources(this.config, this.managerId, runnerId);
      try {
        await this.docker.createRunner(resources);
      } catch (err) {
        this.log(`Could not start runner for run ${assignment.runId}: ${err instanceof Error ? err.message : String(err)}`);
        await this.docker.removeRunnerDirectories(resources).catch(() => undefined);
        await this.api.runnerExited(runnerId, assignment.runId, null).catch(() => undefined);
        return;
      }
      const runner: ManagedRunner = {
        resources, state: "busy", runId: assignment.runId, createdAt: Date.now(),
      };
      this.runners.set(runnerId, runner);
      // The container is still booting; wait for its handoff socket before posting the JobSpec.
      const deadline = Date.now() + this.config.runnerStartTimeoutMs;
      let handedOff = false;
      while (Date.now() < deadline && !handedOff) {
        const status = await queryRunnerStatus(resources.socketPath, 750);
        if (status === "ready") { handedOff = true; break; }
        const containerState = await this.docker.getContainerState(resources.containerName);
        if (containerState !== null && containerState.status !== "running" && containerState.status !== "created" && containerState.status !== "starting") break;
        await sleep(250);
      }
      if (!handedOff) {
        this.log(`Runner ${runnerId} did not become ready for run ${assignment.runId}; interrupting it.`);
        await this.api.runnerExited(runnerId, assignment.runId, null).catch(() => undefined);
        this.runners.delete(runnerId);
        await this.docker.destroyRunner(resources).catch(() => undefined);
        return;
      }
      await this.startAssignment(runner, assignment);
    }
  }

  private async replenishIdle(): Promise<void> {
    const desiredIdle = this.config.minIdleRunners;
    if (desiredIdle <= 0) return;
    const counts = this.counts();
    if (counts.idle >= desiredIdle) return;
    if (this.runners.size >= this.config.maxRunners) return;
    try {
      await this.createIdleRunner();
    } catch (err) {
      this.log(`Could not create idle runner: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async removeIdleRunners(): Promise<void> {
    for (const [runnerId, runner] of [...this.runners.entries()]) {
      if (runner.state === "busy") continue;
      this.log(`Removing idle runner ${runnerId} while draining.`);
      await this.docker.destroyRunner(runner.resources).catch(() => undefined);
      this.runners.delete(runnerId);
    }
  }

  /** Stops claiming/prewarming, removes idle containers and waits up to the grace period for active jobs. */
  async shutdown(): Promise<void> {
    this.localDraining.value = true;
    await this.sendHeartbeat();
    await this.removeIdleRunners().catch(() => undefined);
    const deadline = Date.now() + this.config.shutdownGraceSeconds * 1000;
    while (Date.now() < deadline) {
      const busy = [...this.runners.values()].filter(runner => runner.state === "busy").length;
      if (busy === 0) break;
      await sleep(500);
    }
    this.stopped = true;
    if (this.heartbeatTimer !== undefined) clearInterval(this.heartbeatTimer);
    if (this.pollTimer !== undefined) clearInterval(this.pollTimer);
    // Active containers are intentionally left running on timeout; a restarted manager adopts them.
  }
}

export type { AgentManagerActiveRun };
