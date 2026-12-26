import { triggerFieldsConfig } from "./fields.js";
import type { NodeDefinition, NodeView } from "./types.js";

/** Read-only outputs, separate from the fields accepted by Run, actions and pipeline calls. */
export const PIPELINE_INPUT_SYSTEM_FIELDS = [
  { name: "isCalledFromAction", type: "boolean", description: "True only when a ticket action started this run." },
  { name: "actionTicketId", type: "text", description: "ID of the ticket where the action was launched." },
  { name: "actionKey", type: "text", description: "Stable key of the action that started this run." },
] as const;

export function isPipelineInputSystemField(name: string): boolean {
  return PIPELINE_INPUT_SYSTEM_FIELDS.some(field => field.name === name);
}

const manualOutputs = (node: NodeView): readonly string[] =>
  [...(node.fields?.length ? node.fields.map(field => field.name) : ["text"]),
    ...PIPELINE_INPUT_SYSTEM_FIELDS.map(field => field.name)];

export const manualNode = {
  kind: "trigger",
  label: "Pipeline input",
  group: "triggers",
  icon: "run",
  accent: "emerald",
  hint: "Receives pipeline inputs and identifies the ticket action that started the run.",
  inputs: [],
  outputs: ["text"],
  role: "manual",
  entry: true,
  outputsFor: manualOutputs,
  portType: (_node, port) => PIPELINE_INPUT_SYSTEM_FIELDS.find(field => field.name === port)?.type,
  config: triggerFieldsConfig,
} satisfies NodeDefinition;
