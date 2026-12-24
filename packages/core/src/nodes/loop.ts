import { z } from "zod";
import { dynamicTextSchema } from "../dynamic.js";
import { branchCompareTypes, branchConditions } from "./branch.js";
import { keySchema, type NodeDefinition } from "./types.js";

/**
 * For each exposes two flow outputs: `items` continues after all iterations with the collected
 * array on its `items` output, and `each` starts the body that runs once per input item.
 * A For each output node inside the body chooses the JSON value collected for each iteration.
 */
export const forNode = {
  kind: "loop.for",
  label: "For each",
  group: "flow",
  icon: "list",
  accent: "cyan",
  hint: "Runs the Each item branch once per input item, then continues from Items with the collected array.",
  inputs: ["items", "start"],
  requiredInputs: ["items"],
  outputs: ["item", "index", "state", "items", "done"],
  flowBranches: ["items", "each"],
  config: { loopId: keySchema.optional() },
  portType: (_node, port) => (port === "items" ? "json" : port === "index" ? "number" : undefined),
} satisfies NodeDefinition;

/** Collects one JSON value per For each iteration; end the body with this node. */
export const loopResultNode = {
  kind: "loop.result",
  label: "For each output",
  group: "flow",
  icon: "flag",
  accent: "cyan",
  hint: "Ends one For each iteration and collects Value as the result item. Leave Value blank to collect the previous node's JSON output.",
  inputs: ["value"],
  outputs: [],
  terminal: true,
  portType: (_node, port) => port === "value" ? "json" : undefined,
} satisfies NodeDefinition;

export const whileNode = {
  kind: "loop.while",
  label: "While",
  group: "flow",
  icon: "zap",
  accent: "violet",
  hint: "Repeats its body while the current value passes the condition; wire the updated value into next.",
  inputs: ["start", "next"],
  requiredInputs: ["start"],
  outputs: ["value", "iterations", "done"],
  dynamicFields: [{ key: "compareText", label: "Comparison value" }],
  config: {
    loopId: keySchema.optional(),
    condition: z.enum(branchConditions).optional(),
    compareType: z.enum(branchCompareTypes).optional(),
    compareText: dynamicTextSchema.optional(),
    /** Safety bound: a loop that is still true after this many iterations fails the node. */
    maxIterations: z.number().int().min(1).max(200).optional(),
  },
  portType: (_node, port) => (port === "iterations" ? "number" : undefined),
} satisfies NodeDefinition;
