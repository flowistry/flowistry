import type { ToolDefinition } from "./types.js";

export const ticketGetCommentsTool = {
  kind: "ticket.comments",
  name: "get_ticket_comments",
  group: "tickets",
  icon: "comment",
  label: "Get ticket comments",
  hint: "Reads a ticket's comment thread, oldest first.",
  description:
    "Read all comments on one ticket in this project. Accepts a board number like #12, a bare number, or a UUID. "
    + "Returns the comments in chronological order with their author, body and timestamps.",
  parameters: {
    type: "object",
    properties: {
      ticketId: { type: "string", description: "The ticket whose comments to read: #12, 12, or a UUID." },
    },
    required: ["ticketId"],
  },
  service: "ticketDetail",
} satisfies ToolDefinition;

export const ticketAddCommentTool = {
  kind: "ticket.comment",
  name: "add_ticket_comment",
  group: "tickets",
  icon: "commentAdd",
  label: "Add ticket comment",
  hint: "Posts a comment on a ticket.",
  description:
    "Add a comment to one ticket in this project. Accepts a board number like #12, a bare number, or a UUID. "
    + "The comment is attributed to this pipeline run. Returns the created comment.",
  parameters: {
    type: "object",
    properties: {
      ticketId: { type: "string", description: "The ticket to comment on: #12, 12, or a UUID." },
      body: { type: "string", description: "The comment text to post." },
    },
    required: ["ticketId", "body"],
  },
  service: "ticketEdit",
} satisfies ToolDefinition;
