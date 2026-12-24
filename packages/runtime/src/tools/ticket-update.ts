import { missingEditor, type TicketChanges } from "../nodes/types.js";
import { optionalString, stringArg, type ToolContext } from "./types.js";

const TEXT_FIELDS = ["title", "description", "statusId", "typeId"] as const;

/** Applies the fields the model passed to the ticket, leaving the rest untouched. */
export async function ticketUpdate({ arguments: args, data }: ToolContext) {
  const ticketId = stringArg(args, "ticketId", "update_ticket");
  const changes: TicketChanges = { ticketId };
  for (const field of TEXT_FIELDS) {
    const value = optionalString(args, field);
    if (value !== undefined) changes[field] = value;
  }
  if (Object.keys(changes).length === 1)
    throw new Error("update_ticket: pass at least one field to change.");
  const result = await (data.editTicket ?? missingEditor)(changes);
  return { number: result.number, updated: Object.keys(changes).filter(key => key !== "ticketId") };
}
