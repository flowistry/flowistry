import type { ToolDefinition } from "./types.js";

export const ticketUpdateTool = {
  kind: "ticket.update",
  name: "update_ticket",
  group: "tickets",
  icon: "edit",
  label: "Update ticket",
  hint: "Edits a ticket's title, description, column or type.",
  description:
    "Change fields of one ticket in this project. Only the fields you pass are written. "
    + "statusId and typeId are ids from that ticket's board — call list_board with the ticket's boardId "
    + "first when you need to look them up. Returns the ticket's number.",
  parameters: {
    type: "object",
    properties: {
      ticketId: { type: "string", description: "The ticket to edit: a board number such as #12 or 12, or a UUID." },
      title: { type: "string", description: "New title." },
      description: { type: "string", description: "New description, in Markdown." },
      statusId: { type: "string", description: "Board column id, as returned by list_board." },
      typeId: { type: "string", description: "Ticket type id, as returned by list_board." },
    },
    required: ["ticketId"],
  },
  service: "ticketEdit",
} satisfies ToolDefinition;
