/**
 * A checklist is a small JSON array carried between nodes:
 * `[{ id, text, status, evidence? }]`. The Agent's built-in completion checklist and the graph
 * checklist nodes share these shapes, parsing rules and rendering so a checklist written by one
 * can be inspected or updated by the other.
 */
export const agentChecklistStatuses = ["pending", "in_progress", "done"] as const;
export type AgentChecklistStatus = (typeof agentChecklistStatuses)[number];

export interface AgentChecklistItem {
  id: string;
  text: string;
  status: AgentChecklistStatus;
  /** What proves a done item: a file, command, test result or concrete observation. */
  evidence?: string;
  /** Which model turn last updated this item, counting from 1 (Agent checklist only). */
  updatedTurn?: number;
}

export interface ChecklistStats {
  total: number;
  done: number;
  remaining: number;
  complete: boolean;
}

const MAX_CHECKLIST_ITEMS = 100;
const MAX_ITEM_TEXT = 2000;
const MAX_EVIDENCE = 2000;

function normalizeStatus(value: unknown): AgentChecklistStatus {
  return typeof value === "string" && (agentChecklistStatuses as readonly string[]).includes(value)
    ? value as AgentChecklistStatus
    : "pending";
}

function normalizeItems(entries: readonly unknown[], source: string): AgentChecklistItem[] {
  if (entries.length > MAX_CHECKLIST_ITEMS)
    throw new Error(`${source}: a checklist can hold at most ${MAX_CHECKLIST_ITEMS} items.`);
  const used = new Set<string>();
  return entries.map((entry, index) => {
    if (typeof entry === "string") {
      const text = entry.trim();
      if (text === "") throw new Error(`${source}: item ${index + 1} is empty.`);
      return { id: `item-${index + 1}`, text: text.slice(0, MAX_ITEM_TEXT), status: "pending" };
    }
    if (entry === null || typeof entry !== "object" || Array.isArray(entry))
      throw new Error(`${source}: item ${index + 1} must be a string or an object with a text field.`);
    const record = entry as Record<string, unknown>;
    if (typeof record.text !== "string" || record.text.trim() === "")
      throw new Error(`${source}: item ${index + 1} has no text.`);
    const rawId = typeof record.id === "string" && record.id.trim() !== "" ? record.id.trim() : `item-${index + 1}`;
    let id = rawId;
    let suffix = 2;
    while (used.has(id)) id = `${rawId}-${suffix++}`;
    used.add(id);
    const evidence = typeof record.evidence === "string" && record.evidence.trim() !== ""
      ? record.evidence.trim().slice(0, MAX_EVIDENCE) : undefined;
    return {
      id,
      text: record.text.trim().slice(0, MAX_ITEM_TEXT),
      status: normalizeStatus(record.status),
      ...(evidence !== undefined && { evidence }),
      ...(typeof record.updatedTurn === "number" && Number.isFinite(record.updatedTurn)
        && { updatedTurn: Math.round(record.updatedTurn) }),
    };
  });
}

const stripListItem = (line: string): string =>
  line.replace(/^\s*(?:[-*]|\d+\.)\s+/, "").replace(/^\[[ xX]\]\s+/, "").trim();

/**
 * Turns a Checklist node's input into items: a JSON array of strings/objects, or newline-separated
 * text (Markdown bullets and `- [ ]` checkboxes are stripped). Plain text that merely starts with
 * `[` falls back to lines when it is not valid JSON.
 */
export function checklistFromInput(input: string): AgentChecklistItem[] {
  const trimmed = input.trim();
  if (trimmed === "") return [];
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    let parsed: unknown;
    let parsedOk = true;
    try { parsed = JSON.parse(trimmed); }
    catch { parsedOk = false; }
    if (parsedOk) {
      if (!Array.isArray(parsed))
        throw new Error("Checklist: JSON input must be an array of items.");
      return normalizeItems(parsed, "Checklist");
    }
  }
  const lines = trimmed.split(/\r?\n/).map(stripListItem).filter(line => line !== "");
  return normalizeItems(lines, "Checklist");
}

/** Parses the checklist JSON carried on wires between checklist nodes. */
export function parseChecklist(text: string, source = "Checklist"): AgentChecklistItem[] {
  let parsed: unknown;
  try { parsed = JSON.parse(text); }
  catch { throw new Error(`${source}: expected checklist JSON.`); }
  if (!Array.isArray(parsed)) throw new Error(`${source}: checklist must be a JSON array.`);
  return normalizeItems(parsed, source);
}

export function checklistStats(items: readonly AgentChecklistItem[]): ChecklistStats {
  const done = items.filter(item => item.status === "done").length;
  return { total: items.length, done, remaining: items.length - done, complete: done === items.length };
}

/** Markdown a model or a human can read directly. */
export function checklistToMarkdown(items: readonly AgentChecklistItem[]): string {
  return items.map(item => {
    const box = item.status === "done" ? "x" : " ";
    const suffix = item.evidence !== undefined
      ? ` — evidence: ${item.evidence}`
      : item.status === "in_progress" ? " (in progress)" : "";
    return `- [${box}] ${item.id}: ${item.text}${suffix}`;
  }).join("\n");
}
