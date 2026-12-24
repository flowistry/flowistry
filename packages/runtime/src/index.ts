import { startRunnerServer } from "./runner.js";

export { runJob, startRunnerServer } from "./runner.js";
export { executeCommand } from "./command.js";
export { RunWorkspace } from "./workspace.js";
export { JobClient } from "./job-client.js";
export { RunnerMetrics, collectMetricSample, readMemoryUsage } from "./metrics.js";

// When launched as the container entrypoint, start the idle handoff server. Importing this module
// from tests or tools should not start listening; check the executable entry argument.
const isMain = process.argv[1] !== undefined && /(?:^|\/)(?:index|runner)\.(?:js|ts)$/.test(process.argv[1]);
if (isMain) {
  startRunnerServer().catch(err => {
    console.error("Runner failed to start:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
