import {
  agentChecklistStatuses, checklistFromInput, checklistStats, checklistToMarkdown, parseChecklist,
  type AgentChecklistItem, type AgentChecklistStatus,
} from "@flowistry/core";
import type { NodeContext, Ports } from "./types.js";

const EVIDENCE_LIMIT = 2000;

function parseIndex(text: string | undefined, label: string): number {
  const trimmed = (text ?? "").trim();
  if (!/^\d+$/.test(trimmed)) throw new Error(`${label}: index must be a non-negative whole number.`);
  return Number(trimmed);
}

/** Builds a checklist from Markdown-ish lines or a JSON array of strings/objects. */
export async function checklistCreate({ inputs }: NodeContext): Promise<Ports> {
  const raw = inputs.items;
  if (raw === undefined || raw.trim() === "")
    throw new Error("Checklist has no items — provide lines or a JSON array.");
  const items = checklistFromInput(raw);
  return {
    checklist: JSON.stringify(items),
    text: checklistToMarkdown(items),
    total: String(items.length),
  };
}

/** Reads one item by 0-based index (For each's index port feeds this directly). */
export async function checklistItem({ inputs }: NodeContext): Promise<Ports> {
  const items = parseChecklist(inputs.checklist ?? "", "Get checklist item");
  const index = parseIndex(inputs.index, "Get checklist item");
  const item = items[index];
  if (item === undefined)
    throw new Error(`Get checklist item: index ${index} is out of range for a ${items.length}-item checklist.`);
  return {
    id: item.id,
    text: item.text,
    status: item.status,
    evidence: item.evidence ?? "",
    total: String(items.length),
  };
}

/** Updates one item selected by id or 0-based index; returns the whole updated checklist. */
export async function checklistUpdate({ inputs }: NodeContext): Promise<Ports> {
  const items = parseChecklist(inputs.checklist ?? "", "Update checklist item");
  const idText = (inputs.id ?? "").trim();
  const indexText = (inputs.index ?? "").trim();
  let index: number;
  if (idText !== "") {
    index = items.findIndex(item => item.id === idText);
    if (index === -1)
      throw new Error(`Update checklist item: no item has id “${idText}”. Use one of: ${items.map(item => item.id).join(", ")}.`);
  } else if (indexText !== "") {
    index = parseIndex(indexText, "Update checklist item");
    if (index >= items.length)
      throw new Error(`Update checklist item: index ${index} is out of range for a ${items.length}-item checklist.`);
  } else {
    throw new Error("Update checklist item: wire either an id or an index to choose the item.");
  }
  const statusText = (inputs.status ?? "").trim() || "done";
  if (!(agentChecklistStatuses as readonly string[]).includes(statusText))
    throw new Error("Update checklist item: status must be pending, in_progress or done.");
  const status = statusText as AgentChecklistStatus;
  const evidence = (inputs.evidence ?? "").trim();
  if (status === "done" && evidence === "")
    throw new Error("Update checklist item: evidence is required when marking an item done.");
  const updatedItem: AgentChecklistItem = { ...items[index]!, status };
  if (evidence !== "") updatedItem.evidence = evidence.slice(0, EVIDENCE_LIMIT);
  else delete updatedItem.evidence;
  const updated = items.map((item, i) => (i === index ? updatedItem : item));
  const stats = checklistStats(updated);
  return {
    checklist: JSON.stringify(updated),
    text: checklistToMarkdown(updated),
    id: updatedItem.id,
    status: updatedItem.status,
    done: String(stats.done),
    remaining: String(stats.remaining),
    complete: String(stats.complete),
  };
}

/** Branching node: forwards the checklist on `true` when all items are done, else on `false`. */
export async function checklistComplete({ inputs }: NodeContext): Promise<Ports> {
  const items = parseChecklist(inputs.checklist ?? "", "Checklist complete?");
  const stats = checklistStats(items);
  return { [stats.complete ? "true" : "false"]: inputs.checklist ?? "" };
}
