import type { ToolDefinition } from "./types.js";

export const runCommandTool = {
  kind: "run_command",
  name: "run_command",
  group: "execution",
  icon: "terminal",
  label: "Run command",
  hint: "Runs a shell command in the run workspace (tests, lint, build).",
  description:
    "Run a shell command inside this job's repository workspace. The command runs asynchronously with a "
    + "timeout, clipped output and a scrubbed environment (no Flowistry tokens or provider keys). Use it to "
    + "install dependencies, run tests, lint or build code you changed. Returns stdout, stderr, exitCode, "
    + "ok, timedOut, truncated and durationMs.",
  parameters: {
    type: "object",
    properties: {
      command: { type: "string", description: "Shell command to run in the workspace." },
      cwd: { type: "string", description: "Optional working directory relative to the repository workspace." },
      timeoutSeconds: { type: "number", description: "Optional timeout in seconds (default 120, max 3600)." },
    },
    required: ["command"],
  },
  service: "command",
} satisfies ToolDefinition;
