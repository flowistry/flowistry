import { z } from "zod";
import { triggerFieldsConfig } from "./fields.js";
import type { NodeDefinition, NodeView } from "./types.js";

export const ticketTriggers = ["ticket.created", "ticket.updated", "ticket.moved", "ticket.deleted", "ticket.fields_changed", "ticket.actions_changed"] as const;
export const approvalTriggers = ["approval.completed", "approval.rejected"] as const;
export type ApprovalTrigger = typeof approvalTriggers[number];
export function isApprovalTrigger(kind: string): kind is ApprovalTrigger {
  return approvalTriggers.some(event => event === kind);
}
export const reviewTriggers = ["review.created", "review.updated", "review.checks_completed", "review.changes_requested", "review.approved", "review.merged", "review.closed"] as const;
export type ReviewTrigger = typeof reviewTriggers[number];
export function isReviewTrigger(kind: string): kind is ReviewTrigger {
  return reviewTriggers.some(event => event === kind);
}
export function requiresEvent(kind: string) {
  return isReviewTrigger(kind) || isApprovalTrigger(kind);
}
export type TicketTrigger = ReviewTrigger | typeof ticketTriggers[number] | ApprovalTrigger;

export const TICKET_EVENT_LABELS: Record<TicketTrigger, string> = {
  "review.created": "Review created", "review.updated": "Review updated", "review.checks_completed": "Review checks completed",
  "review.changes_requested": "Review changes requested", "review.approved": "Review approved",
  "review.merged": "Review merged", "review.closed": "Review closed",
  "approval.completed": "Approval completed", "approval.rejected": "Approval rejected",
  "ticket.fields_changed": "Fields changed",
  "ticket.actions_changed": "Actions changed",
  "ticket.created": "Created", "ticket.updated": "Updated", "ticket.moved": "Moved", "ticket.deleted": "Deleted",
};

/** The built-in ports every ticket source exposes unless its fields are customised. */
export const ticketPorts = ["title", "ticketId", "ticketNumber", "statusId", "typeId", "boardId"] as const;

/** The built-in ports as configured fields, for triggerFields and old-snapshot migration. */
export const ticketFields = ticketPorts.map(name => ({
  id: name, name, type: name === "ticketNumber" ? "number" as const : "text" as const,
}));

/** Pre-rename implicit ports, kept only so old run snapshots still execute and render. */
export const legacyTicketFields = ticketFields.map(field => field.name === "ticketNumber"
  ? { ...field, id: "number", name: "number" } : field);

/** A source with custom fields exposes those names; otherwise it exposes the built-in ticket ports. */
export function ticketSourceOutputs(node: NodeView): readonly string[] {
  return node.fields?.length ? node.fields.map(field => field.name) : ticketPorts;
}

export const ticketLockConfig = { preventManualChanges: z.boolean().optional() };

// Every ticket source can be narrowed to one board; empty = any board.
const triggerConfig = { ...triggerFieldsConfig, ...ticketLockConfig, boardId: z.uuid().optional() };

/** Filters only the general event trigger understands. */
const generalConfig = {
  ...triggerConfig,
  events: z.array(z.enum(ticketTriggers)).max(ticketTriggers.length).optional(),
  typeIds: z.array(z.uuid()).max(50).optional(),
  statusIds: z.array(z.uuid()).max(50).optional(),
};

export const ticketCreatedNode = {
  kind: "ticket.created", label: "Ticket created", group: "triggers", icon: "plus", accent: "emerald",
  hint: "Starts when a ticket is created in this project.",
  inputs: [], outputs: ticketPorts, role: "ticketSource", outputsFor: ticketSourceOutputs, config: triggerConfig,
} satisfies NodeDefinition;

export const ticketUpdatedNode = {
  kind: "ticket.updated", label: "Ticket updated", group: "triggers", icon: "rename", accent: "emerald",
  hint: "Starts when a ticket is edited without changing columns.",
  inputs: [], outputs: ticketPorts, role: "ticketSource", outputsFor: ticketSourceOutputs, config: triggerConfig,
} satisfies NodeDefinition;

export const fieldsChangedNode = {
  kind: "ticket.fields_changed", label: "Ticket fields changed", group: "triggers", icon: "braces", accent: "emerald",
  hint: "Starts when custom fields change. Optionally watch a single field key.",
  inputs: [], outputs: [...ticketPorts, "changedKeys", "fieldRevision"], role: "ticketSource",
  outputsFor: () => [...ticketPorts, "changedKeys", "fieldRevision"],
  portType: (_node, port) => port === "fieldRevision" ? "number" : undefined,
  config: { ...triggerConfig, watchField: z.string().max(64).optional() },
} satisfies NodeDefinition;

export const ticketMovedNode = {
  kind: "ticket.moved", label: "Ticket moved", group: "triggers", icon: "boards", accent: "emerald",
  hint: "Starts when a ticket changes board columns.",
  inputs: [], outputs: ticketPorts, role: "ticketSource", outputsFor: ticketSourceOutputs, config: triggerConfig,
} satisfies NodeDefinition;

export const ticketDeletedNode = {
  kind: "ticket.deleted", label: "Ticket deleted", group: "triggers", icon: "trash", accent: "emerald",
  hint: "Supplies the ticket values captured before deletion.",
  inputs: [], outputs: ticketPorts, role: "ticketSource", outputsFor: ticketSourceOutputs, config: triggerConfig,
} satisfies NodeDefinition;

export const ticketActionsChangedNode = {
  kind: "ticket.actions_changed", label: "Ticket actions changed", group: "triggers", icon: "zap", accent: "emerald",
  hint: "Starts when a ticket-specific action is added, replaced or removed.",
  inputs: [], outputs: [...ticketPorts, "actionKey", "actionOperation"], role: "ticketSource",
  outputsFor: node => node.fields?.length ? node.fields.map(field => field.name)
    : [...ticketPorts, "actionKey", "actionOperation"],
  config: triggerConfig,
} satisfies NodeDefinition;

export const ticketAnyNode = {
  kind: "ticket.any", label: "General event trigger", group: "triggers", icon: "filter", accent: "emerald",
  hint: "Starts on the ticket events you pick, narrowed to the types and columns you choose.",
  inputs: [], outputs: ticketPorts, role: "ticketSource", wildcard: true,
  outputsFor: ticketSourceOutputs,
  config: generalConfig,
} satisfies NodeDefinition;
