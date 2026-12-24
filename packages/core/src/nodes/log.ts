import { z } from "zod";
import { dynamicTextSchema } from "../dynamic.js";
import type { NodeDefinition } from "./types.js";

/** Severity labels a Log node accepts; the runner writes them into the run log. */
export const logLevels = ["debug", "info", "warn", "error"] as const;
export type LogLevel = typeof logLevels[number];

export const LOG_LEVEL_LABELS: Record<LogLevel, string> = {
  debug: "Debug", info: "Info", warn: "Warning", error: "Error",
};

/** Writes a rendered text message to the run log and forwards it as this step's text. */
export const logNode = {
  kind: "log",
  label: "Log message",
  group: "logging",
  icon: "book",
  accent: "cyan",
  hint: "Writes a message to this run's log at the chosen level.",
  inputs: ["message"],
  requiredInputs: ["message"],
  outputs: ["text"],
  dynamicFields: [{ key: "message", label: "Message", multiline: true }],
  config: {
    message: dynamicTextSchema.optional(),
    logLevel: z.enum(logLevels).optional(),
  },
} satisfies NodeDefinition;

/** Pretty-prints the incoming value into the run log, then forwards the original text. */
export const logValueNode = {
  kind: "log.value",
  label: "Log value",
  group: "logging",
  icon: "eye",
  accent: "cyan",
  hint: "Pretty-prints a value from the flow into this run's log.",
  inputs: ["value"],
  requiredInputs: ["value"],
  outputs: ["text"],
  config: {
    logLevel: z.enum(logLevels).optional(),
  },
} satisfies NodeDefinition;
