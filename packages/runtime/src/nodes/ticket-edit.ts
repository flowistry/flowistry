import { ticketEditFields, ticketLabelsSchema, type TicketEditField } from "@flowistry/core";
import { encodeValue } from "./encode.js";
import { missingEditor, type NodeContext, type Ports, type TicketChanges } from "./types.js";

const FIELD_LABELS: Record<TicketEditField, string> = {
  title: "title", description: "description", statusId: "column", typeId: "type", labels: "labels",
};

function readLabels(text: string): string[] {
  return ticketLabelsSchema.parse(encodeValue("Labels", "array", text));
}

/**
 * Applies an Edit ticket node. Only wired, non-blank inputs change their field, so a flow can
 * rewrite a title without touching the column or the other way round.
 */
export async function ticketEdit({ inputs, data }: NodeContext): Promise<Ports> {
  const ticketId = inputs.ticketId?.trim() ?? "";
  if (ticketId === "") throw new Error("Edit ticket needs a ticket ID on its input.");
  const changes: TicketChanges = { ticketId };
  const applied: string[] = [];
  for (const field of ticketEditFields) {
    const value = inputs[field]?.trim();
    if (value !== undefined && value !== "") {
      if (field === "labels") changes.labels = readLabels(value);
      else changes[field] = value;
      applied.push(FIELD_LABELS[field]);
    }
  }
  if (applied.length === 0) throw new Error("Edit ticket has nothing to change: supply a title, description, column, type or labels.");
  const { number } = await (data.editTicket ?? missingEditor)(changes);
  return { ticketId, text: `Ticket #${number} — ${applied.join(", ")}` };
}

export async function ticketCreate({ inputs, data }: NodeContext): Promise<Ports> {
  if (!data.createTicket) throw new Error("Ticket creation is unavailable in this worker.");
  const ticket = await data.createTicket({
    title: inputs.title?.trim() ?? "",
    description: inputs.description,
    boardId: inputs.boardId?.trim() || undefined,
    statusId: inputs.statusId?.trim() || undefined,
    typeId: inputs.typeId?.trim() || undefined,
    labels: inputs.labels?.trim() ? readLabels(inputs.labels) : undefined,
    dedupeKey: inputs.dedupeKey?.trim() || undefined,
  });
  return { ticketId: ticket.id, ticketNumber: String(ticket.number), boardId: ticket.boardId, text: `Ticket #${ticket.number}` };
}
