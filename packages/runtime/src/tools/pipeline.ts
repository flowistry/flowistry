import {
  PIPELINE_TOOL_DEFAULT_TIMEOUT_SECONDS, PIPELINE_TOOL_MAX_TIMEOUT_SECONDS,
  type PipelineToolDefinition, type ToolSettingsValues,
} from "@flowistry/core";
import type { RunData } from "../nodes/types.js";
import { settingNumber, settingString } from "./types.js";

/** Executes one pipeline preset as a normal child run, waiting or queueing according to its settings. */
export async function runPipelineTool(
  tool: PipelineToolDefinition,
  args: Record<string, unknown>,
  config: ToolSettingsValues | undefined,
  data: RunData,
) {
  if (data.executeChildren === undefined) throw new Error("Pipeline tools are unavailable in this runtime.");
  const fieldNames = new Set(tool.inputFields.map(field => field.name));
  for (const key of Object.keys(args)) {
    if (!fieldNames.has(key)) throw new Error(`Unknown input “${key}” for pipeline tool “${tool.name}”.`);
  }
  const values: Record<string, string> = {};
  for (const field of tool.inputFields) {
    const raw = args[field.name];
    if (raw === undefined || raw === null) continue;
    if (typeof raw === "string") values[field.name] = raw;
    else if (typeof raw === "number" || typeof raw === "boolean") values[field.name] = String(raw);
    else throw new Error(`Input “${field.name}” must be a string, number or boolean.`);
  }
  for (const field of tool.inputFields) {
    if (field.required !== true) continue;
    const value = values[field.name] ?? field.default ?? "";
    if (value.trim() === "") throw new Error(`Input “${field.name}” is required for pipeline tool “${tool.name}”.`);
  }
  const mode = settingString(config, "mode") === "queue" ? "queue" : "wait";
  const timeoutSeconds = Math.min(PIPELINE_TOOL_MAX_TIMEOUT_SECONDS,
    Math.max(1, Math.round(settingNumber(config, "timeoutSeconds", PIPELINE_TOOL_DEFAULT_TIMEOUT_SECONDS))));
  const runs = await data.executeChildren([tool.pipelineId], values, mode === "wait", timeoutSeconds, tool.inputNodeId, true);
  const run = runs[0];
  if (run === undefined) throw new Error(`Pipeline tool “${tool.name}” did not return a run.`);
  const failed = mode === "wait" && run.status !== "succeeded";
  return {
    pipeline: { id: tool.pipelineId, name: tool.pipelineName, tool: tool.name },
    mode,
    runId: run.id,
    runNumber: run.number,
    status: run.status,
    output: mode === "wait" ? run.output : null,
    ...(failed ? { error: run.error ?? `Pipeline run ${run.status}.` } : {}),
  };
}
