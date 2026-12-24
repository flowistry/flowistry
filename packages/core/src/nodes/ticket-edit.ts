import type { NodeDefinition } from "./types.js";

/** The fields an Edit ticket node can change, in the order its inputs are listed. */
export const ticketEditFields = ["title", "description", "statusId", "typeId", "labels"] as const;
export type TicketEditField = typeof ticketEditFields[number];

export const ticketEditNode = {
  kind: "ticket.edit",
  label: "Edit ticket",
  group: "tickets",
  subgroup: "general",
  icon: "edit",
  accent: "violet",
  hint: "Changes a ticket. Labels replaces the full list, and [] clears it. Column and type must be on the ticket's board.",
  inputs: ["ticketId", ...ticketEditFields],
  requiredInputs: ["ticketId"],
  outputs: ["ticketId", "text"],
  portType: (_node, port) => port === "labels" ? "json" : undefined,
  service: "ticketEdit",
} satisfies NodeDefinition;

export const ticketCreateNode = {
  kind: "ticket.create",
  label: "Create ticket",
  group: "tickets",
  subgroup: "general",
  icon: "plus",
  accent: "emerald",
  hint: "Creates a ticket in this project. An optional deduplication key reuses the ticket this pipeline already created for that key.",
  inputs: ["title", "description", "boardId", "statusId", "typeId", "labels", "dedupeKey"],
  requiredInputs: ["title"],
  outputs: ["ticketId", "ticketNumber", "boardId", "text"],
  portType: (_node, port) => port === "labels" ? "json" : port === "ticketNumber" ? "number" : undefined,
} satisfies NodeDefinition;
