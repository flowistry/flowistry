import { nodeCatalog } from "@flowistry/core";
import { missingBoard, type NodeContext, type Ports } from "./types.js";

/** Lists the project's types or columns, plus the selected entry when the node has one. */
export async function board({ node, inputs, data }: NodeContext): Promise<Ports> {
  const kind = node.kind === "board.columns" ? "board.columns" : "board.types";
  const read = data.readBoard ?? missingBoard;
  // A wired boardId (e.g. from a ticket trigger) wins over the node's static board selection.
  const boardId = inputs.boardId?.trim() || node.boardId;
  const rows = await read(kind, boardId);
  const [listPort, idPort] = nodeCatalog[kind]!.outputs;
  const outputs: Ports = { [listPort!]: JSON.stringify(rows) };
  if (node.boardEntryId) {
    if (!rows.some(row => row.id === node.boardEntryId))
      throw new Error(`The selected ${kind === "board.types" ? "ticket type" : "column"} no longer exists on this board.`);
    outputs[idPort!] = node.boardEntryId;
  }
  return outputs;
}
