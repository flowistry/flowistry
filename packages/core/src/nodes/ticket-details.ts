import type { PortType } from "./fields.js";
import type { NodeDefinition } from "./types.js";

/** Individual ticket fields, plus the complete ticket as JSON text on `json`. */
export const ticketDetailPorts = [
  "fields", "fieldRevision",
  "ticketId", "ticketNumber", "title", "description", "statusId", "typeId", "boardId", "labels", "createdBy", "createdAt", "updatedAt", "json",
] as const;

/** Ports that are not plain text: the board number and the two dates. */
export const ticketDetailTypes: Record<string, PortType | undefined> = {
  fields: "json", fieldRevision: "number",
  ticketNumber: "number", createdAt: "date", updatedAt: "date",
};

export const ticketDetailsNode = {
  kind: "ticket.details",
  label: "Get ticket details",
  group: "tickets",
  subgroup: "general",
  icon: "eye",
  accent: "cyan",
  hint: "Fetches every field of a ticket by its ID or number.",
  inputs: ["ticketId"],
  outputs: ticketDetailPorts,
  service: "ticketDetail",
  portType: (_node, port) => ticketDetailTypes[port],
} satisfies NodeDefinition;
