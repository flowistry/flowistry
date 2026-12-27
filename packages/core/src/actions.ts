import { z } from "zod";
import { ticketStatusColors, ticketStatusIcons, type Ticket } from "./tickets.js";
import type { PipelineRun } from "./pipelines.js";
import type { TriggerField } from "./nodes/fields.js";

export const actionKey = z.string().trim().regex(/^[a-zA-Z0-9_-]{1,80}$/);
/** Values submitted to the target Pipeline input when an action is launched. */
export const actionValues = z.record(actionKey, z.string().max(8000))
  .refine(v => Object.keys(v).length <= 100, "Too many action inputs.");
/** Target input values stored on the action instead of asking the user when it is clicked. */
export const actionPresetValues = z.record(actionKey, z.string().max(8000))
  .refine(v => Object.keys(v).length <= 100, "Too many preset action inputs.");
export const actionInputConfigSchema = z.object({
  mode: z.enum(["text", "expression"]).default("text"),
  value: z.string().max(8000).default(""),
});
export type ActionInputConfig = z.infer<typeof actionInputConfigSchema>;
/** Per-field preset configuration on an Add Ticket Action graph node. */
export const actionInputConfigs = z.record(actionKey, actionInputConfigSchema)
  .refine(v => Object.keys(v).length <= 100, "Too many action inputs.");
const transliteration = Object.fromEntries(Array.from("абвгдеёжзийклмнопрстуфхцчшщъыьэюя").map((c, i) =>
  [c, "a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch _ y _ e yu ya".split(" ")[i]]));
export function generatedActionKey(label: string) {
  return Array.from(label.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase())
    .map(c => transliteration[c] ?? c).join("").normalize("NFKD").replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-").slice(0, 80).replace(/^-|-$/g, "");
}

/**
 * Button and dialog presentation only. Inputs are always read from the selected Pipeline input
 * node, so an action cannot define its own fields or control types.
 */
export const actionFormSchema = z.object({
  submit: z.string().max(80).default(""),
  style: z.enum(["primary", "secondary"]).default("secondary"),
  lock: z.boolean().default(false),
  openRun: z.boolean().default(false),
  removeOnSuccess: z.boolean().default(false),
});
export type ActionForm = z.infer<typeof actionFormSchema>;

export const ACTION_DESCRIPTION_LIMIT = 8000;
export const ticketActionSchema = z.object({
  key: actionKey,
  label: z.string().trim().min(1).max(100),
  description: z.string().trim().max(ACTION_DESCRIPTION_LIMIT).default(""),
  icon: z.enum(ticketStatusIcons).default("zap"),
  color: z.enum(ticketStatusColors).default("indigo"),
  order: z.number().int().min(0).max(9999).default(10),
  pipelineId: z.uuid(),
  inputNodeId: z.string().trim().min(1).max(160),
  /** Values supplied by the action instead of asking in the ticket dialog. */
  presetValues: actionPresetValues.optional(),
  form: actionFormSchema.optional(),
  confirmation: z.string().trim().max(500).default(""),
  repeat: z.enum(["always", "once", "once-per-creation", "until-success"]).default("always"),
  statusIds: z.array(z.uuid()).max(500).default([]),
  typeIds: z.array(z.uuid()).max(500).default([]),
});
export type TicketAction = z.infer<typeof ticketActionSchema>;
export type SavedAction = TicketAction & { id: string; revision: string };
export interface AvailableAction extends SavedAction {
  source: "board" | "ticket";
  pipelineName: string;
  pipelineRevision: number;
  /** Fields defined by the target Pipeline input, excluding ticket context fields. */
  fields: TriggerField[];
  running: boolean;
  disabledReason?: string;
  lastRun?: Pick<PipelineRun, "id" | "number" | "status" | "createdAt" | "startedAt"> & { pipelineId: string };
}
export const actionLaunchSchema = z.object({
  requestId: z.uuid(), revision: z.uuid(), pipelineRevision: z.number().int().positive(),
  values: actionValues, confirmed: z.boolean(),
});
export type ActionLaunch = z.infer<typeof actionLaunchSchema>;
export const ticketActionChange = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("add"), ticketId: z.uuid(), action: ticketActionSchema }),
  z.object({ operation: z.literal("remove"), ticketId: z.uuid(), key: actionKey }),
]);
export type TicketActionChange = z.infer<typeof ticketActionChange>;

export function actionMatches(action: Pick<TicketAction, "statusIds" | "typeIds">, ticket: Pick<Ticket, "typeId" | "statusId">) {
  return (!action.statusIds.length || action.statusIds.includes(ticket.statusId))
    && (!action.typeIds.length || action.typeIds.includes(ticket.typeId));
}

// These inputs are supplied by the server even when a caller bypasses the form.
export function actionContext(ticket: Pick<Ticket, "id" | "number" | "boardId" | "statusId" | "typeId">, user: string) {
  return { ticketId: ticket.id, ticketNumber: String(ticket.number), boardId: ticket.boardId,
    statusId: ticket.statusId, typeId: ticket.typeId, triggeredBy: user };
}
export const actionContextFields = ["ticketId", "ticketNumber", "boardId", "statusId", "typeId", "triggeredBy"];
