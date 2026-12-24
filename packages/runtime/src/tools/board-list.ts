import { missingBoard } from "../nodes/types.js";
import { optionalString, type ToolContext } from "./types.js";

/** Lists a board's ticket types or columns, so the model can resolve ids. */
export async function boardList({ arguments: args, data }: ToolContext) {
  const kind = args.kind;
  if (kind !== "types" && kind !== "columns")
    throw new Error("list_board: “kind” must be “types” or “columns”.");
  const boardId = optionalString(args, "boardId");
  const rows = await (data.readBoard ?? missingBoard)(
    kind === "types" ? "board.types" : "board.columns",
    boardId,
  );
  return rows;
}
