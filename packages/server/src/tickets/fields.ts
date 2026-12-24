import { isDeepStrictEqual } from "node:util";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  appliesTo, fieldDefinition, fieldSettings, validFieldValue, type FieldPatch, type FieldSettings,
  type FieldValues, type TicketAuthor,
} from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import {
  boards, fieldHistory, projects, repositories, ticketArtifacts, ticketFieldSettings, tickets, ticketTypes, users,
  type TicketRow,
} from "../db/schema/index.js";
import { onTicketEvent } from "../pipelines/dispatch.js";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function readSettings(q: Pick<Db, "select">, projectId: string) {
  const [row] = await q.select().from(ticketFieldSettings).where(eq(ticketFieldSettings.projectId, projectId));
  return row?.settings ?? fieldSettings.parse({});
}

async function lockSettings(tx: Tx, projectId: string) {
  await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).for("update");
  return readSettings(tx, projectId);
}

async function storeSettings(tx: Tx, projectId: string, input: FieldSettings) {
  const settings = fieldSettings.parse({ ...input, revision: input.revision + 1 });
  await tx.insert(ticketFieldSettings).values({ projectId, settings })
    .onConflictDoUpdate({ target: ticketFieldSettings.projectId, set: { settings } });
  return settings;
}

export async function saveSettings(tx: Tx, projectId: string, settings: FieldSettings) {
  const prior = await lockSettings(tx, projectId);
  if (prior.revision !== settings.revision) throw new AuthError(409, "Field settings changed. Reload before saving.");
  const byKey = new Map(settings.fields.map(f => [f.key, f]));
  if (byKey.size !== settings.fields.length) throw new AuthError(400, "Field keys must be unique.");
  const removed = prior.fields.filter(field => !byKey.has(field.key));
  for (const field of prior.fields) {
    const next = byKey.get(field.key);
    if (next !== undefined && next.type !== field.type)
      throw new AuthError(400, `Archive “${field.key}” instead of changing its type.`);
  }
  const boardRows = await tx.select().from(boards).where(eq(boards.projectId, projectId));
  const types = await tx.select().from(ticketTypes).where(eq(ticketTypes.projectId, projectId));
  for (const f of settings.fields) {
    if (f.archived) continue;
    if ((f.boardId && !boardRows.some(b => b.id === f.boardId)) ||
        (f.typeId && !types.some(t => t.id === f.typeId && t.boardId === f.boardId)))
      throw new AuthError(400, `Choose a valid board and type for ${f.label}.`);
    if (["enum", "multi"].includes(f.type) && (!f.options.length || new Set(f.options).size !== f.options.length))
      throw new AuthError(400, `Add unique choices for ${f.label}.`);
    if (f.defaultValue != null && (!validFieldValue(f, f.defaultValue) || ["artifact", "artifacts"].includes(f.type)))
      throw new AuthError(400, `Invalid default for ${f.label}.`);
    if (f.required && (["artifact", "artifacts"].includes(f.type) || (!f.human && f.defaultValue == null)))
      throw new AuthError(400, `${f.label} must be optional or have a default available at ticket creation.`);
  }
  for (const field of removed) {
    await tx.update(tickets).set({
      fields: sql`${tickets.fields} - ${field.key}::text`,
      fieldRevision: sql`${tickets.fieldRevision} + 1`,
      updatedAt: sql`now()`,
    }).where(and(eq(tickets.projectId, projectId), sql`jsonb_exists(${tickets.fields}, ${field.key})`));
  }
  return storeSettings(tx, projectId, settings);
}

export function visibleFields(config: FieldSettings, ticket: Pick<TicketRow, "fields" | "typeId" | "boardId">) {
  const fields: FieldValues = {};
  for (const field of config.fields) {
    if (!appliesTo(field, ticket)) continue;
    const value = ticket.fields[field.key];
    if (value != null) fields[field.key] = value;
  }
  return fields;
}

/** Caller holds the ticket row lock. Validate the entire patch before committing a revision. */
export async function changeFields(tx: Tx, ticket: TicketRow, patch: FieldPatch, author: TicketAuthor,
  options: { initial?: boolean; previousType?: string; ancestors?: string[]; dispatchedAt?: string;
    single?: { key: string; raw: string } | undefined } = {}) {
  if (patch.expectedRevision !== undefined && patch.expectedRevision !== ticket.fieldRevision)
    throw new AuthError(409, "Ticket fields changed. Reload the ticket before writing.");
  const config = await lockSettings(tx, ticket.projectId);
  const byKey = new Map(config.fields.map(f => [f.key, f]));
  const before: FieldValues = {}, after: FieldValues = {}, fields = { ...ticket.fields };
  const values = { ...patch.values };
  if (options.single) {
    const { key, raw } = options.single;
    const definition = byKey.get(key);
    if (Object.hasOwn(values, key)) throw new AuthError(400, `Supply ${key} only once.`);
    if (!definition || ["boolean", "number", "multi", "artifacts", "json"].includes(definition.type)) {
      try { values[key] = JSON.parse(raw); }
      catch { values[key] = raw; }
    } else values[key] = raw;
  }
  if (options.initial || options.previousType !== undefined) {
    for (const f of config.fields) {
      if (!appliesTo(f, ticket)) continue;
      if (!options.initial && (!f.typeId || f.typeId === options.previousType || fields[f.key] != null)) continue;
      if (!Object.hasOwn(values, f.key) && f.defaultValue != null) values[f.key] = f.defaultValue;
      if (f.required && values[f.key] == null) throw new AuthError(400, `${f.label} is required.`);
    }
  }
  for (const [key, value] of Object.entries(values)) {
    let f = byKey.get(key);
    if (!f && config.dynamic && patch.create && value != null) {
      const type = typeof value === "object" ? "json" : typeof value;
      f = fieldDefinition.parse({ key, label: key.replaceAll("_", " "), type, group: "Dynamic", dynamic: true });
      config.fields.push(f);
    }
    if (!f || !appliesTo(f, ticket)) throw new AuthError(400, `Field “${key}” is not defined for this ticket.`);
    if ((key === options.single?.key || Object.hasOwn(patch.values, key)) && !(author.runId ? f.pipeline : f.human))
      throw new AuthError(403, `${f.label} is read-only for this writer.`);
    if (!validFieldValue(f, value)) throw new AuthError(400, `Invalid ${f.type} value for ${f.label}${f.required ? " (required)" : ""}.`);
    if (value != null && (f.type === "artifact" || f.type === "artifacts")) {
      const ids = Array.isArray(value) ? value.map(String) : [String(value)];
      const rows = await tx.select({ id: ticketArtifacts.id }).from(ticketArtifacts)
        .where(and(eq(ticketArtifacts.ticketId, ticket.id), inArray(ticketArtifacts.id, ids)));
      if (rows.length !== ids.length) throw new AuthError(400, `${f.label} must reference artifacts on this ticket.`);
    }
    if (typeof value === "string") {
      if (f.type === "ticket") {
        const [ref] = await tx.select({ id: tickets.id }).from(tickets).where(and(eq(tickets.projectId, ticket.projectId),
          value.includes("-") ? eq(tickets.id, value) : eq(tickets.number, Number(value.replace("#", "")))));
        if (!ref) throw new AuthError(400, "Unknown ticket reference.");
      }
      if (f.type === "repository" && !(await tx.select({ id: repositories.id }).from(repositories)
        .where(and(eq(repositories.projectId, ticket.projectId), eq(repositories.id, value)))).length)
        throw new AuthError(400, "Unknown project repository.");
      if (f.type === "user" && !(await tx.select({ id: users.id }).from(users).where(eq(users.id, value))).length)
        throw new AuthError(400, "Unknown user.");
    }
    if (isDeepStrictEqual(fields[key] ?? null, value)) continue;
    before[key] = fields[key] ?? null;
    after[key] = value;
    if (value === null) delete fields[key];
    else fields[key] = value;
  }
  if (config.fields.length !== byKey.size) await storeSettings(tx, ticket.projectId, config);
  const keys = Object.keys(after);
  if (!keys.length) return { fields: visibleFields(config, ticket), fieldRevision: ticket.fieldRevision };
  if (JSON.stringify(fields).length > 500_000) throw new AuthError(400, "Ticket fields exceed 500,000 characters. Publish an artifact instead.");
  if (options.dispatchedAt && patch.expectedRevision === undefined) {
    const [conflict] = await tx.select({ revision: fieldHistory.revision }).from(fieldHistory)
      .where(and(eq(fieldHistory.ticketId, ticket.id), sql`${fieldHistory.createdAt} > ${options.dispatchedAt}::timestamptz`,
        sql`${fieldHistory.runId} is distinct from ${author.runId}::uuid`)).orderBy(desc(fieldHistory.revision)).limit(1);
    if (conflict) throw new AuthError(409, "Fields changed after dispatch. Read them again and supply the current field revision.");
  }
  const fieldRevision = ticket.fieldRevision + 1;
  await tx.update(tickets).set({ fields, fieldRevision, updatedAt: sql`now()` }).where(eq(tickets.id, ticket.id));
  await tx.insert(fieldHistory).values({ ...author, ticketId: ticket.id, revision: fieldRevision, before, after });
  if (!options.initial) await onTicketEvent(tx, "ticket.fields_changed",
    { ...ticket, fieldRevision, changedKeys: keys.join(",") }, options.ancestors);
  return { fields: visibleFields(config, { ...ticket, fields }), fieldRevision };
}
