import { z } from "zod";
import { jsonFieldSchema } from "./fields.js";
import type { NodeDefinition, NodeView } from "./types.js";

/** The fields this node packs; each name is an input port and a key of the output object. */
const packedFields = (node: NodeView) => node.jsonFields ?? [];

export const combineNode = {
  kind: "combine",
  label: "Combine fields",
  group: "data",
  icon: "braces",
  accent: "amber",
  hint: "Packs its inputs into one JSON object — wire it into any node's json input.",
  inputs: [],
  outputs: ["json"],
  config: { jsonFields: z.array(jsonFieldSchema).max(12).optional() },
  // Inputs are the fields themselves, so renaming one renames its port.
  extraInputs: node => packedFields(node).map(field => field.name),
  requiredFor: node => packedFields(node).map(field => field.name),
  // A field's value kind also paints its port and converts it into real JSON.
  portType: (node, port) => packedFields(node).find(field => field.name === port)?.type,
} satisfies NodeDefinition;
