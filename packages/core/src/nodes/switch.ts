import { z } from "zod";
import { fieldText, type DynamicText } from "../dynamic.js";
import { branchCompareTypes } from "./branch.js";
import type { NodeDefinition } from "./types.js";

export const SWITCH_CASE_LIMIT = 32;
const caseId = /^case_[1-9]\d{0,8}$/;
const switchCaseSchema = z.object({
  // The port stays with its case when the user edits its value, label or position.
  id: z.string().regex(caseId),
  label: z.string().trim().max(80).optional(),
});
export type SwitchCase = z.infer<typeof switchCaseSchema>;

export function isSwitchPort(port: string): boolean {
  return port === "default" || caseId.test(port);
}

export function switchProblem(cases: readonly SwitchCase[], inputs: Record<string, DynamicText>, complete: boolean): string | null {
  if (!cases.length || cases.length > SWITCH_CASE_LIMIT) return `Add between 1 and ${SWITCH_CASE_LIMIT} cases.`;
  if (new Set(cases.map(c => c.id)).size !== cases.length) return "Case IDs must be unique.";
  if (!complete) return null;
  if (!fieldText(inputs.input1).trim()) return "Enter a value or expression to check.";
  const empty = cases.find(c => !fieldText(inputs[c.id]).trim());
  return empty ? `Enter a comparison value for ${empty.id}.` : null;
}

export const switchNode = {
  kind: "switch",
  label: "Switch case",
  group: "flow",
  icon: "route",
  accent: "violet",
  hint: "Routes a value to the first matching case or to Default.",
  inputs: ["input1"],
  requiredFor: node => node.switchCases?.map(c => c.id) ?? [],
  outputs: ["value", "route"],
  config: {
    switchCases: z.array(switchCaseSchema).min(1).max(SWITCH_CASE_LIMIT).optional(),
    compareType: z.enum(branchCompareTypes).optional(),
  },
} satisfies NodeDefinition;
