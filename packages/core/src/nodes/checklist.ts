import type { NodeDefinition } from "./types.js";

/**
 * Checklist nodes let a flow build, inspect, update and branch on a structured checklist. The value
 * on `checklist` is JSON: `[{ id, text, status, evidence? }]`. Combined with For each / While and a
 * structured LLM Call, a graph can loop over unfinished items, do work, and record evidence until
 * the list is complete — all visible as ordinary wired values in the run trace.
 */
export const checklistNode = {
  kind: "checklist",
  label: "Checklist",
  group: "checklists",
  icon: "list",
  accent: "amber",
  hint: "Turns lines or a JSON array into a checklist with ids and pending statuses.",
  inputs: ["items"],
  requiredInputs: ["items"],
  outputs: ["checklist", "text", "total"],
  portType: (_node, port) => (port === "checklist" ? "json" : port === "total" ? "number" : undefined),
} satisfies NodeDefinition;

export const checklistItemNode = {
  kind: "checklist.item",
  label: "Get checklist item",
  group: "checklists",
  icon: "eye",
  accent: "cyan",
  hint: "Reads one item by 0-based index from a checklist, with its status and evidence.",
  inputs: ["checklist", "index"],
  requiredInputs: ["checklist", "index"],
  outputs: ["id", "text", "status", "evidence", "total"],
  portType: (_node, port) =>
    (port === "checklist" ? "json" : port === "index" || port === "total" ? "number" : undefined),
} satisfies NodeDefinition;

export const checklistUpdateNode = {
  kind: "checklist.update",
  label: "Update checklist item",
  group: "checklists",
  icon: "edit",
  accent: "violet",
  hint: "Sets one item's status by id or 0-based index and returns the updated checklist.",
  // id or index selects the item; status defaults to done, and evidence is required for done.
  inputs: ["checklist", "id", "index", "status", "evidence"],
  requiredInputs: ["checklist"],
  outputs: ["checklist", "text", "id", "status", "done", "remaining", "complete"],
  portType: (_node, port) =>
    (port === "checklist" ? "json"
      : port === "index" || port === "done" || port === "remaining" ? "number"
        : port === "complete" ? "boolean" : undefined),
} satisfies NodeDefinition;

export const checklistCompleteNode = {
  kind: "checklist.complete",
  label: "Checklist complete?",
  group: "checklists",
  icon: "clipboardCheck",
  accent: "emerald",
  hint: "Forwards the checklist down true when every item is done, otherwise false.",
  inputs: ["checklist"],
  requiredInputs: ["checklist"],
  flowBranches: ["true", "false"],
  outputs: ["true", "false"],
  portType: (_node, port) => (port === "checklist" ? "json" : undefined),
} satisfies NodeDefinition;
