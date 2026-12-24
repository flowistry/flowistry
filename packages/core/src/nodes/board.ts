import { z } from "zod";
import type { NodeDefinition, NodeView } from "./types.js";

export const boardLookupKinds = ["board.types", "board.columns"] as const;
export type BoardLookupKind = typeof boardLookupKinds[number];

export function isBoardLookup(kind: string): kind is BoardLookupKind {
  return kind === "board.types" || kind === "board.columns";
}

/** A board lookup writes the whole list, and also the picked entry when one is selected. */
function boardOutputs(node: NodeView): readonly string[] {
  const [list, selected] = node.kind === "board.columns" ? ["columns", "statusId"] : ["types", "typeId"];
  return node.boardEntryId ? [list, selected] : [list];
}

/**
 * Both lookups share one shape: a configured board (or the project default) and an optional
 * preselected entry. Wiring `boardId` overrides the configured board, so a ticket trigger can feed
 * its board into the lookup per run.
 */
const config = { boardId: z.uuid().optional(), boardEntryId: z.uuid().optional() };

export const boardTypesNode = {
  kind: "board.types",
  label: "Get ticket types",
  group: "board",
  icon: "clipboardCheck",
  accent: "cyan",
  hint: "Lists a board's ticket types, plus a preselected type when configured.",
  inputs: ["boardId"],
  requiredInputs: [],
  outputs: ["types", "typeId"],
  service: "board",
  outputsFor: boardOutputs,
  config,
} satisfies NodeDefinition;

export const boardColumnsNode = {
  kind: "board.columns",
  label: "Get board columns",
  group: "board",
  icon: "boards",
  accent: "cyan",
  hint: "Lists a board's columns, plus a preselected column when configured.",
  inputs: ["boardId"],
  requiredInputs: [],
  outputs: ["columns", "statusId"],
  service: "board",
  outputsFor: boardOutputs,
  config,
} satisfies NodeDefinition;
