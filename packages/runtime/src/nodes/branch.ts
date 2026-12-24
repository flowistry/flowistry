import type { BranchCompareType, BranchCondition } from "@flowistry/core";
import { compareValues } from "./shared.js";
import type { NodeContext, Ports } from "./types.js";

/** Forwards input1 down `true` or `false`; the other output carries no value. */
export function branch({ node, inputs }: NodeContext): Ports {
  const value = inputs.input1!;
  // An unwired comparison port falls back to the value typed on the node.
  const right = inputs.input2 ?? inputs.compareText ?? "";
  const matches = compareValues(
    (node.condition as BranchCondition | undefined) ?? "notBlank",
    (node.compareType as BranchCompareType | undefined) ?? "text",
    value, right,
  );
  return { [matches ? "true" : "false"]: value };
}
