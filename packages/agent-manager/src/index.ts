import { AGENT_MANAGER_VERSION, loadManagerConfig, type ManagerConfig } from "./config.js";
import { DockerService } from "./docker-service.js";
import { ensureManagerCredential } from "./registration.js";
import { RunnerPool } from "./runner-pool.js";
import { snapshotResources } from "./resource-monitor.js";

const log = (message: string): void => {
  console.log(`[${new Date().toISOString()}] ${message}`);
};

async function main(): Promise<void> {
  const config: ManagerConfig = loadManagerConfig();
  log(`Starting Agent Manager “${config.name}” (pool ${config.pool}, max ${config.maxRunners}, idle ${config.minIdleRunners}) against ${config.serverUrl}`);
  const docker = new DockerService(config, log);
  await docker.initialize();
  const resources = await snapshotResources();
  const capabilities = [
    process.platform, process.arch, "docker",
    ...(config.containerCli.includes("podman") ? ["podman"] : []),
    ...(config.allowDind ? ["dind"] : []),
  ];
  const { credential, api } = await ensureManagerCredential(config, {
    version: AGENT_MANAGER_VERSION,
    maxRunners: config.maxRunners,
    minIdleRunners: config.minIdleRunners,
    capabilities,
    runnerImage: config.runnerImage,
    runnerImageDigest: docker.imageDigest,
    resources: resources as unknown as Record<string, unknown>,
  }, log);
  log(`Registered as manager ${credential.managerId}.`);
  const pool = new RunnerPool(config, docker, api, credential, log);
  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    log(`Received ${signal}; draining Agent Manager…`);
    try { await pool.shutdown(); }
    finally { process.exit(0); }
  };
  process.on("SIGTERM", () => { void shutdown("SIGTERM"); });
  process.on("SIGINT", () => { void shutdown("SIGINT"); });
  await pool.start();
  log("Agent Manager is online.");
}

main().catch(err => {
  console.error(`Agent Manager failed to start: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
