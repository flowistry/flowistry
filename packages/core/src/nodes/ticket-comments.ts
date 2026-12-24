import type { NodeDefinition } from "./types.js";

/** Reads a ticket's comment thread, oldest first. */
export const ticketCommentsNode = {
  kind: "ticket.comments",
  label: "Get ticket comments",
  group: "tickets",
  subgroup: "comments",
  icon: "book",
  accent: "cyan",
  hint: "Reads a ticket's comments in chronological order, as JSON and readable text.",
  inputs: ["ticketId"],
  requiredInputs: ["ticketId"],
  outputs: ["comments", "text", "count"],
  service: "ticketComments",
  portType: (_node, port) => port === "comments" ? "json" : port === "count" ? "number" : undefined,
} satisfies NodeDefinition;

/** Adds a comment to a ticket as the pipeline run writing it. */
export const ticketCommentNode = {
  kind: "ticket.comment",
  label: "Add ticket comment",
  group: "tickets",
  subgroup: "comments",
  icon: "book",
  accent: "fuchsia",
  hint: "Posts a comment on a ticket; the ticket page shows it as written by this pipeline.",
  inputs: ["ticketId", "body"],
  requiredInputs: ["ticketId", "body"],
  outputs: ["commentId", "ticketId", "createdAt", "text"],
  service: "ticketComment",
  portType: (_node, port) => port === "createdAt" ? "date" : undefined,
} satisfies NodeDefinition;
