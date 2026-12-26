import { z } from "zod";
import { dynamicTextSchema } from "../dynamic.js";
import { MAX_LLM_TIMEOUT_SECONDS, reasoningEfforts } from "../settings.js";
import { jsonFieldSchema } from "./fields.js";
import type { NodeDefinition, NodeView } from "./types.js";

export const llmOutputModes = ["text", "fields"] as const;
export type LlmOutputMode = (typeof llmOutputModes)[number];

/** Existing graphs with configured fields predate the mode switch and stay in fields mode. */
export function llmUsesFields(node: Pick<NodeView, "outputMode" | "jsonFields">): boolean {
  return node.outputMode === "fields" || (node.outputMode === undefined && (node.jsonFields?.length ?? 0) > 0);
}

/** Text mode outputs `text`; fields mode outputs only the configured fields plus `json`. */
const llmOutputs = (node: NodeView): readonly string[] => {
  if (!llmUsesFields(node)) return ["text"];
  const names = (node.jsonFields ?? []).map(field => field.name);
  return names.length === 0 ? ["json"] : names;
};

export const llmNode = {
  kind: "llm",
  label: "LLM Call",
  group: "intelligence",
  icon: "sparkles",
  accent: "fuchsia",
  hint: "Sends the prompt to the configured model; optional structured fields return JSON ports.",
  inputs: ["prompt"],
  outputs: ["text"],
  outputsFor: llmOutputs,
  portType: (node, port) => llmUsesFields(node) ? node.jsonFields?.find(field => field.name === port)?.type : undefined,
  dynamicFields: [
    { key: "prompt", label: "Prompt", multiline: true },
    { key: "systemPrompt", label: "System prompt", multiline: true },
  ],
  config: {
    providerId: z.uuid().optional(),
    /** Model from the selected provider; omitted uses its first model. */
    model: z.string().max(100).optional(),
    /** The instruction itself: a template's `$name` slots become this node's input ports. */
    prompt: dynamicTextSchema.optional(),
    systemPrompt: dynamicTextSchema.optional(),
    temperature: z.number().min(0).max(2).optional(),
    /** How much the model should reason before answering; omitted uses the provider default. */
    reasoningEffort: z.enum(reasoningEfforts).optional(),
    /** How long to wait for the provider, in whole seconds (default 30). */
    timeoutSeconds: z.number().int().min(1).max(MAX_LLM_TIMEOUT_SECONDS).optional(),
    /** Output mode switch: plain text, or structured fields (fields + json only). */
    outputMode: z.enum(llmOutputModes).optional(),
    /** Structured response fields; each field is an output port in fields mode. */
    jsonFields: z.array(jsonFieldSchema).max(12).optional(),
    /** Extra attempts when a structured reply fails JSON parsing or field validation. */
    retries: z.number().int().min(0).max(10).optional(),
    /** Save provider HTTP requests and responses with the run for the Raw HTTP inspector. Defaults to true. */
    logRawHttp: z.boolean().optional(),
  },
} satisfies NodeDefinition;
