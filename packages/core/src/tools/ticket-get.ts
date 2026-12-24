import type { ToolDefinition } from "./types.js";

export const ticketGetTool = {
  kind: "ticket.get",
  name: "get_ticket",
  group: "tickets",
  icon: "ticket",
  label: "Get ticket",
  hint: "Reads one ticket's fields by board number or ID.",
  description:
    "Read one ticket in this project. Accepts a board number like #12, a bare number, or a UUID. "
    + "Returns its id, boardId, number, title, description, statusId, typeId, labels, createdBy, createdAt and updatedAt.",
  parameters: {
    type: "object",
    properties: {
      ticketId: { type: "string", description: "The ticket to read: a board number such as #12 or 12, or a UUID." },
    },
    required: ["ticketId"],
  },
  service: "ticketDetail",
} satisfies ToolDefinition;
