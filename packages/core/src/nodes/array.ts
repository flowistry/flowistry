import { z } from "zod";
import { jsonFieldSchema } from "./fields.js";
import type { NodeDefinition, NodeView } from "./types.js";

/** The fields this node collects, in order. Each name is an input port and a label for its value. */
const arrayFields = (node: NodeView) => node.arrayFields ?? [];

/**
 * The general-purpose companion to **Combine fields**: the same field editor, but the values leave
 * as one JSON array instead of an object — a batch of prompts, a list of ids, any repeated input.
 */
export const arrayNode = {
  kind: "array",
  label: "Array",
  group: "data",
  icon: "list",
  accent: "amber",
  hint: "Collects its inputs into one JSON array, in the order the fields are listed.",
  inputs: [],
  outputs: ["json"],
  config: { arrayFields: z.array(jsonFieldSchema).max(20).optional() },
  // Fields are the ports, so renaming one renames its port.
  extraInputs: node => arrayFields(node).map(field => field.name),
  requiredFor: node => arrayFields(node).map(field => field.name),
  portType: (node, port) => arrayFields(node).find(field => field.name === port)?.type,
} satisfies NodeDefinition;
