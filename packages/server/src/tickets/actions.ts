import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import {
  actionContext, actionContextFields, actionFormSchema, actionMatches, actionPresetValues, executionOrder, migrateGraph,
  normalizeRunValues, resolveInputNodeRef, triggerFields, type ActionLaunch, type AvailableAction,
  type PipelineRun, type SavedAction, type TicketAction, type TicketActionChange, type TriggerField,
} from "@flowistry/core";
import type { Db } from "../db/client.js";
import { pipelines, pipelineRuns, ticketActions, tickets, ticketStatuses, ticketTypes } from "../db/schema/index.js";
import { AuthError } from "../auth/service.js";
import { enqueueRun, onTicketEvent } from "../pipelines/dispatch.js";
import { emit } from "../events/repository.js";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type ActionRow = typeof ticketActions.$inferSelect;
type Target = typeof pipelines.$inferSelect;
type Subject = Pick<typeof tickets.$inferSelect, "id" | "boardId" | "statusId" | "typeId" | "number" | "projectId">;

export function savedAction({ id, revision, key, pipelineId, config }: ActionRow): SavedAction {
  const raw = config as Record<string, unknown>;
  const { values: _legacyValues, form: rawForm, presetValues: rawPresetValues, ...rest } = raw;
  const form = rawForm === undefined ? undefined : actionFormSchema.parse(rawForm);
  const presetValues = rawPresetValues === undefined ? undefined : actionPresetValues.parse(rawPresetValues);
  return {
    ...(rest as Omit<TicketAction, "form" | "presetValues">),
    ...(form !== undefined && { form }), ...(presetValues !== undefined && { presetValues }),
    id, revision, key, pipelineId,
  };
}

function inputFor(target: Target, action: TicketAction) {
  if (target.state !== "enabled") throw new AuthError(409, "Enable the target pipeline to use this action.");
  try {
    const graph = migrateGraph(target.graph);
    const node = resolveInputNodeRef(graph, action.inputNodeId);
    const fields: TriggerField[] = triggerFields(node).map(field => ({ ...field }));
    const context = fields.find(f => actionContextFields.includes(f.name)
      && f.type !== "text" && f.type !== "markdown" && !(f.name === "ticketNumber" && f.type === "number"));
    if (context) throw new Error(`Use a text input for “${context.name}” to receive ticket context.`);
    return { graph, node, fields, plain: fields.length === 0 };
  } catch (err) {
    throw new AuthError(409, err instanceof Error ? err.message : "Check the target pipeline input.");
  }
}

function emptyRequiredPreset(fields: readonly TriggerField[], presetValues: Record<string, string>) {
  return fields.find(field => field.required === true && !actionContextFields.includes(field.name)
    && Object.hasOwn(presetValues, field.name) && (presetValues[field.name] ?? "").trim() === "");
}

async function validateTarget(tx: Tx, projectId: string, action: TicketAction) {
  const [target] = await tx.select().from(pipelines)
    .where(and(eq(pipelines.projectId, projectId), eq(pipelines.id, action.pipelineId))).for("share");
  if (!target) throw new AuthError(404, "No such pipeline in this project.");
  const { node, fields } = inputFor(target, action);
  const { key, pipelineId, presetValues, ...config } = action;
  const available = new Set(fields.filter(f => !actionContextFields.includes(f.name)).map(f => f.name));
  const keptPresets = Object.fromEntries(Object.entries(presetValues ?? {}).filter(([name]) => available.has(name)));
  const requiredPreset = emptyRequiredPreset(fields, keptPresets);
  if (requiredPreset) throw new AuthError(400, `Input “${requiredPreset.name}” is required and cannot be preset to an empty value.`);
  return {
    key, pipelineId,
    config: {
      ...config, inputNodeId: node.id,
      ...(Object.keys(keptPresets).length > 0 && { presetValues: keptPresets }),
    },
    revision: randomUUID(),
  };
}

export async function saveBoardAction(tx: Tx, projectId: string, boardId: string, action: TicketAction, revision?: string) {
  for (const [table, ids] of [[ticketStatuses, action.statusIds], [ticketTypes, action.typeIds]] as const) {
    if (!ids.length) continue;
    const rows = await tx.select({ id: table.id }).from(table)
      .where(and(eq(table.boardId, boardId), inArray(table.id, ids)));
    if (rows.length !== ids.length) throw new AuthError(400, "Choose columns and types from this board.");
  }
  if (action.form?.removeOnSuccess) throw new AuthError(400, "Only per-ticket actions can be removed after success.");
  if (action.repeat === "once-per-creation") throw new AuthError(400, "Once per action creation is only available for ticket actions.");
  const data = await validateTarget(tx, projectId, action);
  const [row] = revision
    ? await tx.update(ticketActions).set(data).where(and(eq(ticketActions.boardId, boardId),
        eq(ticketActions.key, action.key), eq(ticketActions.revision, revision))).returning()
    : await tx.insert(ticketActions).values({ ...data, boardId }).onConflictDoNothing().returning();
  if (!row) throw new AuthError(409, "This key is taken or the action has changed. Reload the board settings.");
  return savedAction(row);
}

export async function changeTicketAction(tx: Tx, projectId: string, change: TicketActionChange, ancestors: string[] = []) {
  const { ticketId } = change;
  const [ticket] = await tx.select().from(tickets)
    .where(and(eq(tickets.projectId, projectId), eq(tickets.id, ticketId))).for("update");
  if (!ticket) throw new AuthError(404, "Ticket not found.");
  const key = change.operation === "add" ? change.action.key : change.key;
  let result;
  if (change.operation === "remove") {
    const rows = await tx.delete(ticketActions)
      .where(and(eq(ticketActions.ticketId, ticketId), eq(ticketActions.key, key))).returning({ id: ticketActions.id });
    if (!rows.length) return { ticketId, key, removed: false };
    result = { ticketId, key, removed: true };
  } else {
    if (change.action.statusIds.length || change.action.typeIds.length)
      throw new AuthError(400, "Only board actions take column and type filters.");
    const data = await validateTarget(tx, projectId, change.action);
    const [row] = await tx.insert(ticketActions).values({ ticketId, ...data })
      .onConflictDoUpdate({ target: [ticketActions.ticketId, ticketActions.key], set: data }).returning();
    result = { ticketId, key, actionId: row!.id };
  }
  await emit(tx, {
    entityType: "project", entityId: projectId, type: "ticket.actions_changed",
    payload: {
      ticketId, actionKey: key, operation: change.operation,
      ...("actionId" in result && { actionId: result.actionId }),
    },
  });
  await onTicketEvent(tx, "ticket.actions_changed",
    { ...ticket, actionKey: key, actionOperation: change.operation }, ancestors);
  return result;
}

// Kanban needs a flag, not full button configurations or pipeline graphs.
export const hasActions = sql<boolean>`exists (
  select 1 from ticket_actions a where a.ticket_id = tickets.id or
    (a.board_id = tickets.board_id
      and (a.config->'statusIds' = '[]'::jsonb or a.config->'statusIds' ? tickets.status_id::text)
      and (a.config->'typeIds' = '[]'::jsonb or a.config->'typeIds' ? tickets.type_id::text))
)`;

async function applicable(db: Pick<Db, "select">, ticket: Subject) {
  const rows = await db.select().from(ticketActions)
    .where(or(eq(ticketActions.boardId, ticket.boardId), eq(ticketActions.ticketId, ticket.id)));
  const byKey = new Map<string, ActionRow>();
  for (const row of rows) {
    if (actionMatches(row.config, ticket) && (row.ticketId || !byKey.has(row.key))) byKey.set(row.key, row);
  }
  return [...byKey.values()].sort((a, b) => a.config.order - b.config.order || a.key.localeCompare(b.key));
}

interface ActionHistoryRow {
  actionId: string | null;
  actionRevision: string | null;
  pipelineId: string;
  id: string;
  number: number;
  status: PipelineRun["status"];
  createdAt: string;
  startedAt: string | null;
  succeeded: boolean;
}

async function history(db: Pick<Db, "selectDistinctOn">, ticketId: string, ids: string[]) {
  const rows = await db.selectDistinctOn([pipelineRuns.actionId, pipelineRuns.actionRevision], {
    actionId: pipelineRuns.actionId, actionRevision: pipelineRuns.actionRevision,
    pipelineId: pipelineRuns.pipelineId, id: pipelineRuns.id, number: pipelineRuns.number, status: pipelineRuns.status,
    createdAt: pipelineRuns.createdAt, startedAt: pipelineRuns.startedAt,
    succeeded: sql<boolean>`bool_or(${pipelineRuns.status} = 'succeeded') over (partition by ${pipelineRuns.actionId})`,
  }).from(pipelineRuns).where(and(eq(pipelineRuns.ticketId, ticketId), inArray(pipelineRuns.actionId, ids)))
    .orderBy(pipelineRuns.actionId, pipelineRuns.actionRevision, desc(pipelineRuns.createdAt));
  const byAction = new Map<string, ActionHistoryRow[]>();
  for (const row of rows) {
    if (row.actionId === null) continue;
    const list = byAction.get(row.actionId) ?? [];
    list.push(row);
    byAction.set(row.actionId, list);
  }
  return byAction;
}

function latestRun(rows: readonly ActionHistoryRow[] | undefined, action: SavedAction): ActionHistoryRow | undefined {
  if (rows === undefined || rows.length === 0) return undefined;
  const matching = action.repeat === "once-per-creation"
    ? rows.filter(row => row.actionRevision === action.revision)
    : rows;
  return matching.reduce<ActionHistoryRow | undefined>((latest, row) =>
    latest === undefined || row.createdAt > latest.createdAt ? row : latest, undefined);
}

function inProgress(last?: { status: string }) {
  return last?.status === "queued" || last?.status === "running";
}

function blockReason(action: TicketAction, last?: { status: string; succeeded: boolean }) {
  if (!last) return;
  if (inProgress(last)) return "Already queued or running.";
  if (action.repeat === "once") return "Already run on this ticket.";
  if (action.repeat === "once-per-creation") return "Already run for this action creation.";
  if (action.repeat === "until-success" && last.succeeded) return "Already succeeded on this ticket.";
}

export async function listActions(db: Db, ticket: Subject, canReadRuns: boolean): Promise<AvailableAction[]> {
  const rows = await applicable(db, ticket);
  if (!rows.length) return [];
  const targets = await db.select().from(pipelines)
    .where(and(eq(pipelines.projectId, ticket.projectId), inArray(pipelines.id, rows.map(r => r.pipelineId))));
  const byId = new Map(targets.map(target => [target.id, target]));
  const previous = await history(db, ticket.id, rows.map(row => row.id));
  return rows.flatMap<AvailableAction>(row => {
    const target = byId.get(row.pipelineId);
    if (!target) return [];
    const action = savedAction(row);
    const last = latestRun(previous.get(row.id), action);
    let fields: TriggerField[] = [];
    let disabledReason = blockReason(action, last);
    try {
      const presetValues = action.presetValues ?? {};
      const targetFields = inputFor(target, action).fields;
      const requiredPreset = emptyRequiredPreset(targetFields, presetValues);
      if (requiredPreset && disabledReason === undefined)
        disabledReason = `Required input “${requiredPreset.name}” is empty.`;
      fields = targetFields
        .filter(f => !actionContextFields.includes(f.name) && !Object.hasOwn(presetValues, f.name));
    } catch (err) { disabledReason = err instanceof Error ? err.message : "Pipeline input unavailable."; }
    return [{ ...action, fields, running: inProgress(last), source: row.ticketId ? "ticket" : "board", pipelineName: target.name,
      pipelineRevision: target.revision, ...(disabledReason && { disabledReason }),
      ...(canReadRuns && last && { lastRun: {
        id: last.id, pipelineId: last.pipelineId, number: last.number, status: last.status,
        createdAt: last.createdAt, startedAt: last.startedAt,
      } }) }];
  });
}

// The caller holds the ticket row lock, shared with ticket edits and dynamic action changes.
export async function launchAction(tx: Tx, ticket: Subject, id: string, input: ActionLaunch, user: string) {
  const [prior] = await tx.select({ pipelineId: pipelineRuns.pipelineId }).from(pipelineRuns).where(and(
    eq(pipelineRuns.id, input.requestId), eq(pipelineRuns.actionId, id),
    eq(pipelineRuns.ticketId, ticket.id), eq(pipelineRuns.requestedBy, user)));
  if (prior) return { ...prior, id: input.requestId };
  const row = (await applicable(tx, ticket)).find(r => r.id === id);
  if (!row) throw new AuthError(409, "This action is no longer available on this ticket.");
  const [target] = await tx.select().from(pipelines)
    .where(and(eq(pipelines.id, row.pipelineId), eq(pipelines.projectId, ticket.projectId))).for("update");
  const [current] = await tx.select().from(ticketActions)
    .where(and(eq(ticketActions.id, id), eq(ticketActions.revision, input.revision))).for("share");
  if (!target || !current || current.revision !== row.revision || target.revision !== input.pipelineRevision)
    throw new AuthError(409, "Action or pipeline changed. Reopen the action.");
  const action = savedAction(row);
  const { graph, fields, node, plain } = inputFor(target, action);
  if (!input.confirmed) throw new AuthError(400, "Confirm this action first.");
  const reason = blockReason(action, latestRun((await history(tx, ticket.id, [id])).get(id), action));
  if (reason) throw new AuthError(409, reason);
  const context: Record<string, string> = actionContext(ticket, user);
  const presetValues = action.presetValues ?? {};
  const supplied: Record<string, string> = Object.fromEntries(fields.map(f => [f.name, f.default ?? ""]));
  for (const [key, value] of Object.entries(presetValues)) {
    if (!fields.some(f => f.name === key) || actionContextFields.includes(key)) continue;
    supplied[key] = value;
  }
  for (const [key, value] of Object.entries(input.values)) {
    if (!fields.some(f => f.name === key) || actionContextFields.includes(key))
      throw new AuthError(400, fields.length === 0 ? "This action has no inputs." : "Only pipeline input fields may be submitted.");
    if (Object.hasOwn(presetValues, key)) throw new AuthError(400, `Input “${key}” is supplied by this action.`);
    if (value.length > 8000) throw new AuthError(400, "Input exceeds 8000 characters.");
    supplied[key] = value;
  }
  for (const f of fields) if (Object.hasOwn(context, f.name)) supplied[f.name] = context[f.name]!;
  let values: Record<string, string> | null = null;
  let text = "";
  try {
    executionOrder(graph, true);
    if (fields.length > 0) {
      values = normalizeRunValues(fields, supplied);
      text = values[fields[0]!.name] ?? "";
    }
  } catch (err) { throw new AuthError(400, err instanceof Error ? err.message : "Invalid action input."); }
  if (plain && text.length > 4000) throw new AuthError(400, "Plain text input exceeds 4000 characters.");
  const run = await enqueueRun(tx, { ...target, graph }, { id: input.requestId, requestedBy: user,
    input: text.slice(0, 4000), values: plain ? null : values, ticketId: ticket.id, inputNodeId: node.id,
    actionId: id, actionRevision: current.revision, actionKey: action.key, actionLabel: action.label,
    preventManualChanges: action.form?.lock ?? false,
    ...(row.ticketId && action.form?.removeOnSuccess && { removeActionRevision: row.revision }) });
  if (!run) throw new AuthError(409, "This request ID is in use.");
  return { ...run, pipelineId: target.id };
}
