import type { AgentManagerActiveRun } from "@flowistry/core";
import type { ManagerConfig } from "./config.js";
import { DockerService, runnerResources, type RunnerResources } from "./docker-service.js";
import type { AgentApi } from "./registration.js";

export interface AdoptedRunner {
  resources: RunnerResources;
  runId: string;
}

export interface ReconcileResult {
  adopted: AdoptedRunner[];
}

/**
 * Startup reconciliation: adopt running runner containers that belong to active server jobs,
 * interrupt active jobs whose runner disappeared, and destroy orphaned containers/directories.
 */
export async function reconcileManagedContainers(
  docker: DockerService,
  config: ManagerConfig,
  api: AgentApi,
  managerId: string,
  log: (message: string) => void,
): Promise<ReconcileResult> {
  const { jobs } = await api.listJobs();
  const activeByRunner = new Map<string, AgentManagerActiveRun>();
  for (const job of jobs) if (job.runnerId !== null) activeByRunner.set(job.runnerId, job);
  const containers = await docker.listManagedContainers(managerId);
  const runnerContainers = new Map<string, typeof containers[number][]>();
  const orphanRunnerIds = new Set<string>();
  for (const container of containers) {
    const runnerId = container.labels["runner-id"];
    const kind = container.labels["flowistry-kind"] ?? "runner";
    if (runnerId === undefined || runnerId === "") {
      await docker.removeContainer(container.name);
      continue;
    }
    if (!activeByRunner.has(runnerId)) {
      orphanRunnerIds.add(runnerId);
      continue;
    }
    if (kind === "runner") {
      const list = runnerContainers.get(runnerId) ?? [];
      list.push(container);
      runnerContainers.set(runnerId, list);
    }
  }
  for (const runnerId of orphanRunnerIds) {
    const resources = runnerResources(config, managerId, runnerId);
    // Remove every container sharing this runner label, including the DinD sidecar.
    for (const container of containers) {
      if (container.labels["runner-id"] === runnerId) await docker.removeContainer(container.name);
    }
    await docker.removeRunnerDirectories(resources);
  }
  const adopted: AdoptedRunner[] = [];
  for (const job of jobs) {
    if (job.runnerId === null) continue;
    const containersForRunner = runnerContainers.get(job.runnerId) ?? [];
    const running = containersForRunner.find(container => container.status === "running");
    if (running !== undefined) {
      const resources = runnerResources(config, managerId, job.runnerId);
      resources.containerName = running.name;
      adopted.push({ resources, runId: job.runId });
      log(`Adopted running runner ${job.runnerId} for run ${job.runId}.`);
      continue;
    }
    const exited = containersForRunner[0];
    const reason = exited ? `exited (${exited.status})` : "is missing";
    log(`Active run ${job.runId} runner ${reason}; interrupting it.`);
    await api.runnerExited(job.runnerId, job.runId, exited?.exitCode ?? null).catch(err => {
      log(`Could not report interrupted runner: ${err instanceof Error ? err.message : String(err)}`);
    });
    // Even if the runner disappeared, its Docker daemon can still be alive.
    for (const container of containers) {
      if (container.labels["runner-id"] === job.runnerId) await docker.removeContainer(container.name);
    }
    await docker.removeRunnerDirectories(runnerResources(config, managerId, job.runnerId));
  }
  // Adopt sidecars by leaving them running; destroyRunner removes them by the deterministic name.
  return { adopted };
}
