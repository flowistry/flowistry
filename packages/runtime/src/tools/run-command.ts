import { missingCommand } from "../nodes/types.js";
import { optionalString, stringArg, type ToolContext } from "./types.js";

/** Runs a model-directed shell command in the Agent's root directory (or the job workspace). */
export async function runCommand({ arguments: args, data, root: agentRoot }: ToolContext) {
  const command = stringArg(args, "command", "run_command");
  const cwd = optionalString(args, "cwd");
  const rawTimeout = args.timeoutSeconds;
  let timeoutMs = 120_000;
  if (rawTimeout !== undefined && rawTimeout !== null) {
    const parsed = typeof rawTimeout === "number" ? rawTimeout : Number(rawTimeout);
    if (!Number.isFinite(parsed) || parsed <= 0) throw new Error("run_command: “timeoutSeconds” must be a positive number.");
    timeoutMs = Math.min(3_600, Math.max(1, Math.round(parsed))) * 1000;
  }
  const root = agentRoot?.trim();
  const runner = data.runCommand ?? missingCommand;
  return runner({
    command, cwd,
    ...(root !== undefined && root !== "" ? { root } : {}),
    timeoutMs, failOnNonZero: false, maxOutputBytes: 64 * 1024,
  });
}
