import type { ToolDefinition } from "./types.js";

export const boardListTool = {
  kind: "board.list",
  name: "list_board",
  group: "board",
  icon: "boards",
  label: "List board",
  hint: "Lists a board's ticket types or columns with their ids.",
  description:
    "List a board's ticket types or board columns (statuses). Pass boardId to choose the board; "
    + "omit it for the project's default board. Use it to turn a name into the id that "
    + "update_ticket expects. Returns an array of { id, name }.",
  parameters: {
    type: "object",
    properties: {
      kind: {
        type: "string", enum: ["types", "columns"],
        description: "What to list: ticket types, or board columns (statuses).",
      },
      boardId: { type: "string", description: "Board id to list; omit for the default board." },
    },
    required: ["kind"],
  },
  service: "board",
} satisfies ToolDefinition;
