import { missingReader, type NodeContext, type Ports } from "./types.js";

/** Puts a fetched ticket on the Get ticket details ports; `labels` travels as JSON. */
export async function ticketDetails({ inputs, data }: NodeContext): Promise<Ports> {
  const ref = inputs.ticketId?.trim() ?? "";
  if (ref === "") throw new Error("Get ticket details needs a ticket ID or number on its input.");
  const ticket = await (data.readTicket ?? missingReader)(ref);
  return {
    fields: JSON.stringify(ticket.fields ?? {}), fieldRevision: String(ticket.fieldRevision ?? 0),
    ticketId: ticket.id, ticketNumber: String(ticket.number), title: ticket.title, description: ticket.description,
    statusId: ticket.statusId, typeId: ticket.typeId, boardId: ticket.boardId, labels: JSON.stringify(ticket.labels),
    createdBy: ticket.createdBy, createdAt: ticket.createdAt, updatedAt: ticket.updatedAt,
    json: JSON.stringify(ticket),
  };
}
