import { z } from "zod";
import { dynamicTextSchema } from "../dynamic.js";
import type { NodeDefinition } from "./types.js";

/**
 * Runs a shell command in the job's workspace. Commands are executed by the runner's bounded
 * executor: output is clipped, timeout/cancellation kills the whole process group, and child
 * processes receive a scrubbed environment (never runner tokens or provider keys).
 */
export const commandNode = {
  kind: "command",
  label: "Run command",
  group: "execution",
  icon: "run",
  accent: "amber",
  hint: "Runs a command in the workspace, e.g. install, lint, build or tests.",
  inputs: ["command"],
  requiredInputs: ["command"],
  outputs: ["stdout", "stderr", "exitCode", "ok"],
  dynamicFields: [
    { key: "command", label: "Command", multiline: true },
  ],
  portType: (_node, port) => port === "exitCode" ? "number" : port === "ok" ? "boolean" : undefined,
  config: {
    command: dynamicTextSchema.optional(),
    cwd: z.string().max(1000).optional(),
    timeoutSeconds: z.number().int().min(1).max(3600).optional(),
    maxOutputBytes: z.number().int().min(256).max(10_000_000).optional(),
    failOnNonZero: z.boolean().optional(),
    requiresDind: z.boolean().optional(),
  },
} satisfies NodeDefinition;
