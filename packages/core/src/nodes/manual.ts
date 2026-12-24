import { triggerFieldsConfig } from "./fields.js";
import type { NodeDefinition, NodeView } from "./types.js";

/**
 * Generic pipeline entry node: its configured fields are the pipeline's named inputs. The Run
 * dialog fills them today; a future Run-pipeline node can pass them by name.
 */

const manualOutputs = (node: NodeView): readonly string[] =>
  node.fields?.length ? node.fields.map(field => field.name) : ["text"];

export const manualNode = {
  kind: "trigger",
  label: "Pipeline input",
  group: "triggers",
  icon: "run",
  accent: "emerald",
  hint: "Declares named input fields for this pipeline. Runs fill them in and they enter the flow here.",
  inputs: [],
  outputs: ["text"],
  role: "manual",
  entry: true,
  outputsFor: manualOutputs,
  config: triggerFieldsConfig,
} satisfies NodeDefinition;
