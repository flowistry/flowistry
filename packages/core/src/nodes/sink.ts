import type { NodeDefinition } from "./types.js";

/**
 * The end of a flow. It takes text or a packed JSON value — objects and arrays alike — and holds it
 * for the run page; it asks for one of the two, not both, so `requiredInputs` stays empty and the
 * graph check only insists that something is wired into it.
 */
export const sinkNode = {
  kind: "sink",
  label: "Output",
  group: "outputs",
  icon: "flag",
  accent: "amber",
  hint: "Collects the final result — every pipeline needs one of these.",
  inputs: ["text", "json"],
  // Either one is enough: text for prose, json for an object or array.
  requiredInputs: [],
  outputs: [],
  terminal: true,
  portType: (_node, port) => (port === "json" ? "json" : undefined),
} satisfies NodeDefinition;
