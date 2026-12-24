import { z } from "zod";
import { dynamicTextSchema } from "../dynamic.js";
import type { TriggerFieldType } from "./fields.js";
import type { NodeDefinition, NodeView } from "./types.js";

/** How If / else reads its two inputs. Graphs saved before this existed compare as text. */
export const branchCompareTypes = ["text", "textIgnoreCase", "number", "boolean", "date"] as const;
export type BranchCompareType = typeof branchCompareTypes[number];

/** Tests If / else can run. Unary ones look only at `input1`; the rest also read `input2`. */
export const branchConditions = [
  "notBlank", "blank", "isTrue", "isFalse",
  "equals", "notEquals", "contains", "notContains", "startsWith", "endsWith",
  "greaterThan", "greaterThanOrEqual", "lessThan", "lessOrEqual",
] as const;
export type BranchCondition = typeof branchConditions[number];

/** Display names: each condition reads as a sentence after `input1`. */
export const BRANCH_CONDITION_LABELS: Record<BranchCondition, string> = {
  notBlank: "is not blank", blank: "is blank", isTrue: "is true", isFalse: "is false",
  equals: "equals", notEquals: "does not equal", contains: "contains", notContains: "does not contain",
  startsWith: "starts with", endsWith: "ends with", greaterThan: "is greater than",
  greaterThanOrEqual: "is at least", lessThan: "is less than", lessOrEqual: "is at most",
};

export const BRANCH_COMPARE_LABELS: Record<BranchCompareType, string> = {
  text: "Text", textIgnoreCase: "Text, ignore case", number: "Number", boolean: "Yes / no", date: "Date",
};

const unaryBranchConditions: readonly BranchCondition[] = ["notBlank", "blank", "isTrue", "isFalse"];

export function isUnaryBranch(condition: BranchCondition): boolean {
  return unaryBranchConditions.includes(condition);
}

/** The If / else input that carries the comparison value when it is wired instead of typed. */
export const BRANCH_COMPARE_INPUT = "input2";

/** Tests that make sense for a value kind; editors offer only these. */
export function branchConditionsFor(compareType: BranchCompareType): readonly BranchCondition[] {
  if (compareType === "boolean") return ["notBlank", "blank", "isTrue", "isFalse", "equals", "notEquals"];
  if (compareType === "number" || compareType === "date")
    return ["notBlank", "blank", "equals", "notEquals", "greaterThan", "greaterThanOrEqual", "lessThan", "lessOrEqual"];
  return ["notBlank", "blank", "equals", "notEquals", "contains", "notContains", "startsWith", "endsWith",
    "greaterThan", "greaterThanOrEqual", "lessThan", "lessOrEqual"];
}

const branch = (node: NodeView): BranchCondition => (node.condition as BranchCondition | undefined) ?? "notBlank";

/** The value kind an If / else compares as; only its own two input ports are typed by it. */
function branchPortType(node: NodeView, port: string): TriggerFieldType | undefined {
  if (port !== "input1" && port !== BRANCH_COMPARE_INPUT) return undefined;
  const compareType = (node.compareType as BranchCompareType | undefined) ?? "text";
  return compareType === "textIgnoreCase" ? "text" : compareType;
}

export const branchNode = {
  kind: "branch",
  label: "If / else",
  group: "flow",
  icon: "split",
  accent: "violet",
  hint: "Routes matching input values to True and all other values to False.",
  inputs: ["input1"],
  flowBranches: ["true", "false"],
  outputs: ["true", "false"],
  dynamicFields: [{ key: "compareText", label: "Comparison value" }],
  config: {
    condition: z.enum(branchConditions).optional(),
    compareType: z.enum(branchCompareTypes).optional(),
    compareText: dynamicTextSchema.optional(),
  },
  // A binary test exposes its comparison port; a unary one reads input1 only.
  extraInputs: node => (isUnaryBranch(branch(node)) ? [] : [BRANCH_COMPARE_INPUT]),
  portType: branchPortType,
} satisfies NodeDefinition;
