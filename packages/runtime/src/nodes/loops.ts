import type { NodeContext, Ports } from "./types.js";

/** Parses a For each node's `items` input: a JSON array, from an Array node or LLM json field. */
export function parseForItems(raw: string | undefined): unknown[] {
  if (raw === undefined || raw.trim() === "")
    throw new Error("For each has no items — set its items input to a JSON array.");
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error("For each: items must be a JSON array."); }
  if (!Array.isArray(parsed)) throw new Error("For each: items must be a JSON array.");
  return parsed;
}

/** One item as text: strings stay as-is, objects/arrays travel as compact JSON. */
export function forItemText(item: unknown): string {
  if (typeof item === "string") return item;
  if (item === null || item === undefined) return "";
  return JSON.stringify(item);
}

/** Loop controllers are orchestrated by the executor; these entries satisfy the handler registry. */
export async function forEachLoop(_ctx: NodeContext): Promise<Ports> {
  throw new Error("For each is executed by the pipeline engine.");
}

/** The executor captures this node's resolved value as the current iteration's result. */
export async function forEachOutput(_ctx: NodeContext): Promise<Ports> {
  return {};
}

export async function whileLoop(_ctx: NodeContext): Promise<Ports> {
  throw new Error("While is executed by the pipeline engine.");
}
