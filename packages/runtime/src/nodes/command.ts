import type { CommandResult } from "@flowistry/core";
import { missingCommand, type NodeContext, type Ports } from "./types.js";

const DEFAULT_TIMEOUT_SECONDS = 120;
const DEFAULT_MAX_OUTPUT = 64 * 1024;

class CommandFailedError extends Error {
  constructor(message: string, readonly outputs: Ports) {
    super(message);
    this.name = "CommandFailedError";
  }
}

/** Runs a command in the workspace through the runner's bounded executor. */
export async function command({ node, inputs, data }: NodeContext): Promise<Ports> {
  const text = (inputs.command ?? "").trim();
  if (text === "") throw new Error("Run command needs a command to execute.");
  const runner = data.runCommand ?? missingCommand;
  const maxOutputBytes = node.maxOutputBytes ?? DEFAULT_MAX_OUTPUT;
  const result: CommandResult = await runner({
    command: text,
    cwd: node.cwd?.trim() || undefined,
    timeoutMs: (node.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS) * 1000,
    maxOutputBytes,
    failOnNonZero: node.failOnNonZero !== false,
    requiresDind: node.requiresDind === true,
  });
  const ok = result.exitCode === 0 && !result.timedOut;
  const outputs: Ports = {
    stdout: result.stdout,
    stderr: result.stderr,
    exitCode: String(result.timedOut ? 124 : result.exitCode),
    ok: String(ok),
  };
  if (result.timedOut) {
    throw new CommandFailedError(`Run command timed out after ${Math.round((result.durationMs ?? 0) / 1000)}s.`, outputs);
  }
  if (result.exitCode !== 0 && node.failOnNonZero !== false) {
    const detail = result.stderr.trim() || result.stdout.trim();
    throw new CommandFailedError(
      `Run command exited with code ${result.exitCode}${detail === "" ? "." : `: ${detail.slice(0, 400)}`}`,
      outputs,
    );
  }
  return outputs;
}
