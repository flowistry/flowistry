import { BRANCH_CONDITION_LABELS, JSON_INPUT, nodeOutputs, type BranchCompareType, type BranchCondition } from "@flowistry/core";
import type { NodeContext, Ports } from "./types.js";

/** Copies the run payload onto whichever ports this source exposes. The packed `json` output is
 * filled by the executor from these ports, so it is not copied from the seed. */
export function sourceOutputs({ node, seed }: NodeContext): Ports {
  return Object.fromEntries(nodeOutputs(node).filter(port => port !== JSON_INPUT).map(port => [port, seed[port] ?? ""]));
}

const FALSE_WORDS = new Set(["", "false", "0", "no", "off"]);

/** Anything that is not an accepted spelling of “no” counts as true. */
export function truthy(value: string): boolean {
  return !FALSE_WORDS.has(value.trim().toLowerCase());
}

function asNumber(value: string, port: string): number {
  const text = value.trim();
  const parsed = text === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(parsed)) throw new Error(`${port} is not a number: “${text}”.`);
  return parsed;
}

function asDate(value: string, port: string): number {
  const text = value.trim();
  const parsed = text === "" ? Number.NaN : Date.parse(text);
  if (Number.isNaN(parsed)) throw new Error(`${port} is not a date: “${text}”.`);
  return parsed;
}

function ordering<T extends number | string>(condition: BranchCondition, a: T, b: T): boolean {
  if (condition === "equals") return a === b;
  if (condition === "notEquals") return a !== b;
  if (condition === "greaterThan") return a > b;
  if (condition === "greaterThanOrEqual") return a >= b;
  if (condition === "lessThan") return a < b;
  return a <= b;
}

/**
 * One place for If / else semantics. Text compares as written (ignoring case when asked),
 * numbers and dates are parsed — an unparsable value fails the node with a clear message —
 * and yes/no values compare by truthiness, so both spellings of false match each other.
 */
export function compareValues(condition: BranchCondition, compareType: BranchCompareType, left: string, right: string): boolean {
  if (condition === "notBlank") return left.trim().length > 0;
  if (condition === "blank") return left.trim().length === 0;
  if (condition === "isTrue") return truthy(left);
  if (condition === "isFalse") return !truthy(left);
  if (compareType === "text" || compareType === "textIgnoreCase") {
    const a = compareType === "textIgnoreCase" ? left.trim().toLowerCase() : left;
    const b = compareType === "textIgnoreCase" ? right.trim().toLowerCase() : right;
    if (condition === "contains") return a.includes(b);
    if (condition === "notContains") return !a.includes(b);
    if (condition === "startsWith") return a.startsWith(b);
    if (condition === "endsWith") return a.endsWith(b);
    return ordering(condition, a, b);
  }
  if (condition !== "equals" && condition !== "notEquals" && !condition.startsWith("greater") && !condition.startsWith("less"))
    throw new Error(`“${BRANCH_CONDITION_LABELS[condition]}” only compares text.`);
  if (compareType === "boolean")
    return ordering(condition, truthy(left) ? 1 : 0, truthy(right) ? 1 : 0);
  const numeric = compareType === "number";
  return ordering(condition, numeric ? asNumber(left, "input1") : asDate(left, "input1"),
    numeric ? asNumber(right, "input2") : asDate(right, "input2"));
}
