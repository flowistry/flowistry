import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import {
  appliesTo, DEFAULT_FIELD_GROUP, fieldDefinition, fieldSettings, fieldSettingsMigrations, projectImageFileId, validFieldValue,
  type FieldDefinition, type FieldGroupDefinition, type FieldPatch, type FieldSettings, type FieldSettingsMigrations,
  type FieldValues, type FieldUsage, type TicketAuthor,
} from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import {
  boards, files, projects, repositories, ticketArtifacts, ticketFieldSettings, tickets, ticketTypes, users,
  type TicketRow,
} from "../db/schema/index.js";
import { onTicketEvent } from "../pipelines/dispatch.js";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Query = Pick<Db, "execute">;

export async function readSettings(q: Pick<Db, "select">, projectId: string) {
  const [row] = await q.select().from(ticketFieldSettings).where(eq(ticketFieldSettings.projectId, projectId));
  const parsed = row === undefined ? fieldSettings.parse({}) : fieldSettings.parse(row.settings);
  return normalizeGroups(parsed, parsed.fields);
}

async function lockSettings(tx: Tx, projectId: string) {
  await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).for("update");
  return readSettings(tx, projectId);
}

async function storeSettings(tx: Tx, projectId: string, input: FieldSettings) {
  const parsed = fieldSettings.parse({ ...input, revision: input.revision + 1 });
  const normalized = normalizeGroups(parsed, parsed.fields);
  // Legacy rows (or groups created by a dynamic field) get a stable id on every write.
  const groups = normalized.groups.map(group => group.id ? group : { ...group, id: randomUUID() });
  const settings = fieldSettings.parse({ ...normalized, groups });
  await tx.insert(ticketFieldSettings).values({ projectId, settings })
    .onConflictDoUpdate({ target: ticketFieldSettings.projectId, set: { settings } });
  return settings;
}

const groupName = (field: FieldDefinition) => field.group.trim() || DEFAULT_FIELD_GROUP;
const defaultGroup = (name: string): FieldGroupDefinition => ({
  name, description: "", icon: "clipboard-check", color: "slate", sidebar: false, collapsed: false,
});

/** Groups are independent entities: keep empty groups, normalize field references and seed missing ones. */
function normalizeGroups(settings: FieldSettings, fields: FieldDefinition[]): FieldSettings {
  const nextFields = fields.map(field => {
    const group = groupName(field);
    return group === field.group ? field : { ...field, group };
  });
  const groups: FieldGroupDefinition[] = [];
  for (const group of settings.groups) {
    const name = group.name.trim();
    if (!name || groups.some(item => item.name.toLowerCase() === name.toLowerCase())) continue;
    groups.push({ ...group, name });
  }
  for (const field of nextFields) {
    if (!groups.some(group => group.name === field.group)) groups.push(defaultGroup(field.group));
  }
  if (groups.length === 0) groups.push(defaultGroup(DEFAULT_FIELD_GROUP));
  return { ...settings, fields: nextFields, groups };
}

async function readOptionUsage(q: Query, projectId: string, key: string, type: "enum" | "multi") {
  const rows = type === "enum"
    ? await q.execute(sql`
        SELECT t.fields ->> (${key}::text) AS choice, count(*)::int AS count
        FROM tickets t
        WHERE t.project_id = ${projectId}
          AND jsonb_exists(t.fields, ${key}::text)
          AND jsonb_typeof(t.fields -> (${key}::text)) = 'string'
        GROUP BY 1`)
    : await q.execute(sql`
        SELECT opt AS choice, count(*)::int AS count
        FROM tickets t
        CROSS JOIN LATERAL jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(t.fields -> (${key}::text)) = 'array' THEN t.fields -> (${key}::text) ELSE '[]'::jsonb END
        ) AS opt
        WHERE t.project_id = ${projectId} AND jsonb_exists(t.fields, ${key}::text)
        GROUP BY 1`);
  const counts: Record<string, number> = {};
  for (const row of rows.rows as { choice: string | null; count: number }[]) {
    if (row.choice !== null) counts[row.choice] = Number(row.count);
  }
  return counts;
}

/** Ticket and option usage for the settings UI and safe deletion prompts. */
export async function fieldUsage(q: Query, projectId: string, config: FieldSettings): Promise<FieldUsage> {
  const rows = await q.execute(sql`
    SELECT entry.key AS key, count(*)::int AS count
    FROM tickets t
    CROSS JOIN LATERAL jsonb_each(t.fields) AS entry(key, value)
    WHERE t.project_id = ${projectId} AND jsonb_typeof(entry.value) <> 'null'
    GROUP BY entry.key`);
  const ticketsByKey: Record<string, number> = {};
  for (const row of rows.rows as { key: string; count: number }[]) ticketsByKey[row.key] = Number(row.count);
  const options: Record<string, Record<string, number>> = {};
  for (const field of config.fields) {
    if (field.type === "enum" || field.type === "multi")
      options[field.key] = await readOptionUsage(q, projectId, field.key, field.type);
  }
  return { tickets: ticketsByKey, options };
}

export async function saveSettings(
  tx: Tx, projectId: string, settings: FieldSettings, author: TicketAuthor, migrations?: Partial<FieldSettingsMigrations>,
) {
  const prior = await lockSettings(tx, projectId);
  if (prior.revision !== settings.revision) throw new AuthError(409, "Field settings changed. Reload before saving.");

  // Older rows may predate stable field IDs; assign one for this save and persist it below.
  const priorFields: FieldDefinition[] = prior.fields.map(field => field.id ? field : { ...field, id: randomUUID() });
  const priorByKey = new Map(priorFields.map(field => [field.key, field]));
  const priorById = new Map(priorFields.map(field => [field.id!, field]));
  const nextFields: FieldDefinition[] = settings.fields.map(field => {
    if (field.id) return { ...field };
    const legacy = priorByKey.get(field.key);
    return { ...field, id: legacy?.id ?? randomUUID() };
  });

  const priorGroups: FieldGroupDefinition[] = prior.groups.map(group => group.id ? group : { ...group, id: randomUUID() });
  const priorGroupById = new Map(priorGroups.map(group => [group.id!, group]));
  const priorGroupByName = new Map(priorGroups.map(group => [group.name.toLowerCase(), group]));
  const nextGroups: FieldGroupDefinition[] = settings.groups.map(group => {
    if (group.id) return { ...group };
    const legacy = priorGroupByName.get(group.name.toLowerCase());
    return { ...group, id: legacy?.id ?? randomUUID() };
  });
  if (new Set(nextGroups.map(group => group.id)).size !== nextGroups.length)
    throw new AuthError(400, "Group ids must be unique.");
  const groupNames = new Set<string>();
  for (const group of nextGroups) {
    const name = group.name.toLowerCase();
    if (groupNames.has(name)) throw new AuthError(400, `Group “${group.name}” is defined more than once.`);
    groupNames.add(name);
  }
  // A renamed group keeps its identity, so fields still pointing at the old name follow it.
  const groupRenames = new Map<string, string>();
  for (const group of nextGroups) {
    const old = priorGroupById.get(group.id!);
    if (old && old.name !== group.name) groupRenames.set(old.name, group.name);
  }
  for (const field of nextFields) {
    const current = groupName(field);
    const renamed = groupRenames.get(current) ?? current;
    if (renamed !== field.group) field.group = renamed;
  }

  if (new Set(nextFields.map(field => field.id)).size !== nextFields.length)
    throw new AuthError(400, "Field ids must be unique.");
  const nextByKey = new Map(nextFields.map(field => [field.key, field]));
  if (nextByKey.size !== nextFields.length) throw new AuthError(400, "Field keys must be unique.");
  const nextById = new Map(nextFields.map(field => [field.id!, field]));

  for (const field of nextFields) {
    const old = priorById.get(field.id!);
    if (!old) {
      const collision = priorByKey.get(field.key);
      if (collision && collision.id !== field.id) throw new AuthError(409, "Field settings changed. Reload before saving.");
      continue;
    }
    if (old.key !== field.key)
      throw new AuthError(400, `Field key “${old.key}” is permanent. Archive this field and add a new one instead.`);
    if (old.type !== field.type) {
      if (!old.dynamic)
        throw new AuthError(400, `Field “${field.label}” cannot change its type. Archive it and add a new field instead.`);
      // Editing a dynamic field's type promotes it to a regular typed field.
      field.dynamic = false;
    }
  }

  const boardRows = await tx.select().from(boards).where(eq(boards.projectId, projectId));
  const types = await tx.select().from(ticketTypes).where(eq(ticketTypes.projectId, projectId));
  for (const field of nextFields) {
    if (field.archived) continue;
    if ((field.boardId && !boardRows.some(board => board.id === field.boardId)) ||
        (field.typeId && !types.some(type => type.id === field.typeId && type.boardId === field.boardId)))
      throw new AuthError(400, `Choose a valid board and type for ${field.label}.`);
    if (["enum", "multi"].includes(field.type) && (!field.options.length || new Set(field.options).size !== field.options.length))
      throw new AuthError(400, `Add unique choices for ${field.label}.`);
    if (field.defaultValue != null && (!validFieldValue(field, field.defaultValue) || ["artifact", "artifacts"].includes(field.type)))
      throw new AuthError(400, `Invalid default for ${field.label}.`);
    if (field.type === "image" && field.defaultValue != null) {
      const id = projectImageFileId(field.defaultValue);
      const [file] = id ? await tx.select({ id: files.id }).from(files)
        .where(and(eq(files.projectId, projectId), eq(files.id, id))) : [];
      if (!file) throw new AuthError(400, `Default for ${field.label} must be an uploaded project image.`);
    }
    if (field.required && (["artifact", "artifacts"].includes(field.type) || (!field.human && field.defaultValue == null)))
      throw new AuthError(400, `${field.label} must be optional or have a default available at ticket creation.`);
  }

  const migrationInput = fieldSettingsMigrations.parse(migrations ?? {});
  const optionRenames = migrationInput.optionRenames;
  const clearOptions = migrationInput.clearOptions;
  for (const key of [...Object.keys(optionRenames), ...Object.keys(clearOptions)]) {
    if (!nextByKey.has(key)) throw new AuthError(400, `Unknown field for choice migration: ${key}.`);
  }

  const optionTransforms: { field: FieldDefinition; renames: Record<string, string>; clears: Set<string> }[] = [];
  for (const field of nextFields) {
    const renameRaw = optionRenames[field.key] ?? {};
    const clearRaw = clearOptions[field.key] ?? [];
    const isChoice = field.type === "enum" || field.type === "multi";
    if (!isChoice) {
      if (Object.keys(renameRaw).length || clearRaw.length)
        throw new AuthError(400, `Choice changes require an enum or multi field: ${field.key}.`);
      continue;
    }
    const old = priorById.get(field.id!);
    if (!old) {
      if (Object.keys(renameRaw).length || clearRaw.length)
        throw new AuthError(400, `Choices on a new field cannot be migrated: ${field.label}.`);
      continue;
    }
    if (old.type !== field.type) {
      if (Object.keys(renameRaw).length || clearRaw.length)
        throw new AuthError(400, `Changing ${field.label} to ${field.type} cannot be combined with choice migration.`);
      continue;
    }
    const renames: Record<string, string> = {};
    for (const [from, toRaw] of Object.entries(renameRaw)) {
      const to = toRaw.trim();
      if (!to) throw new AuthError(400, `A renamed choice on ${field.label} cannot be empty.`);
      if (from === to) continue;
      if (!old.options.includes(from)) throw new AuthError(400, `Choice “${from}” is not defined on ${field.label}.`);
      if (!field.options.includes(to)) throw new AuthError(400, `Renamed choice “${to}” must be one of the choices for ${field.label}.`);
      if (field.options.includes(from)) throw new AuthError(400, `Choice “${from}” is still present on ${field.label}; remove it to rename it.`);
      renames[from] = to;
    }
    const clears = new Set<string>();
    for (const option of new Set(clearRaw)) {
      if (!old.options.includes(option)) throw new AuthError(400, `Choice “${option}” is not defined on ${field.label}.`);
      if (field.options.includes(option)) throw new AuthError(400, `Choice “${option}” is still present on ${field.label}; remove it to clear it.`);
      if (Object.hasOwn(renames, option)) throw new AuthError(400, `Choice “${option}” cannot be both renamed and cleared on ${field.label}.`);
      clears.add(option);
    }
    const removedOptions = old.options.filter(option => !field.options.includes(option) && !Object.hasOwn(renames, option));
    if (removedOptions.length > 0) {
      const counts = await readOptionUsage(tx, projectId, field.key, field.type === "enum" ? "enum" : "multi");
      const unresolved = removedOptions.filter(option => (counts[option] ?? 0) > 0 && !clears.has(option));
      if (unresolved.length > 0) {
        const first = unresolved[0]!;
        const count = counts[first] ?? 0;
        throw new AuthError(409,
          `Choice “${first}” on “${field.label}” is used by ${count} ticket${count === 1 ? "" : "s"}. Rename it to migrate values or confirm clearing it.`);
      }
    }
    if (Object.keys(renames).length || clears.size) optionTransforms.push({ field, renames, clears });
  }

  // Dynamic fields can be promoted when every saved value already fits the new type.
  for (const field of nextFields) {
    const old = priorById.get(field.id!);
    if (!old || old.type === field.type) continue;
    const rows = await tx.select({ fields: tickets.fields }).from(tickets)
      .where(and(eq(tickets.projectId, projectId), sql`jsonb_exists(${tickets.fields}, ${field.key})`));
    let invalid = 0;
    for (const row of rows) {
      const value = row.fields[field.key];
      if (value != null && !validFieldValue(field, value)) invalid += 1;
    }
    if (invalid > 0) throw new AuthError(400,
      `${invalid} ticket value${invalid === 1 ? "" : "s"} for “${field.label}” do not fit type ${field.type}. Clear them before changing the type.`);
  }

  const removedFields = priorFields.filter(field => !nextById.has(field.id!));
  const transforms: {
    key: string; removed?: boolean; field?: FieldDefinition; renames?: Record<string, string>; clears?: Set<string>;
  }[] = [
    ...removedFields.map(field => ({ key: field.key, removed: true })),
    ...optionTransforms.map(transform => ({ key: transform.field.key, field: transform.field, renames: transform.renames, clears: transform.clears })),
  ];
  if (transforms.length > 0) {
    const affected = await tx.select().from(tickets).where(and(
      eq(tickets.projectId, projectId),
      or(...transforms.map(transform => sql`jsonb_exists(${tickets.fields}, ${transform.key})`)),
    )).for("update");
    for (const ticket of affected) {
      const fields: FieldValues = { ...ticket.fields };
      const changedKeys: string[] = [];
      for (const transform of transforms) {
        if (!Object.hasOwn(ticket.fields, transform.key)) continue;
        const previous = ticket.fields[transform.key] ?? null;
        if (transform.removed) {
          delete fields[transform.key];
          changedKeys.push(transform.key);
          continue;
        }
        const field = transform.field!;
        let nextValue: unknown = previous;
        if (field.type === "enum" && typeof previous === "string") {
          if (transform.clears!.has(previous)) nextValue = null;
          else if (Object.hasOwn(transform.renames!, previous)) nextValue = transform.renames![previous]!;
        } else if (field.type === "multi" && Array.isArray(previous)) {
          const mapped: unknown[] = previous.flatMap((value): unknown[] => typeof value === "string"
            ? (transform.clears!.has(value) ? [] : [transform.renames![value] ?? value])
            : [value]);
          nextValue = [...new Set(mapped)];
        }
        if (isDeepStrictEqual(previous, nextValue)) continue;
        if (nextValue === null || nextValue === undefined) delete fields[transform.key];
        else fields[transform.key] = nextValue as FieldValues[string];
        changedKeys.push(transform.key);
      }
      if (changedKeys.length === 0) continue;
      for (const key of changedKeys) {
        const definition = nextByKey.get(key);
        if (!definition) continue;
        const value = Object.hasOwn(fields, key) ? fields[key] : null;
        if (!validFieldValue(definition, value))
          throw new AuthError(400, `Choice changes would leave “${definition.label}” invalid on ticket #${ticket.number}.`);
      }
      const fieldRevision = ticket.fieldRevision + 1;
      await tx.update(tickets).set({
        fields, fieldRevision, updatedAt: sql`now()`,
        fieldsChangedAt: sql`clock_timestamp()`, fieldsChangedRunId: author.runId,
      }).where(eq(tickets.id, ticket.id));
      await onTicketEvent(tx, "ticket.fields_changed",
        { ...ticket, fieldRevision, changedKeys: changedKeys.join(",") });
    }
  }

  return storeSettings(tx, projectId, { ...settings, groups: nextGroups, fields: nextFields });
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
  const changed: FieldValues = {}, fields = { ...ticket.fields };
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
      f = fieldDefinition.parse({ id: randomUUID(), key, label: key.replaceAll("_", " "), type, group: "Dynamic", dynamic: true });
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
      if (f.type === "image") {
        const id = projectImageFileId(value);
        const [file] = id ? await tx.select({ id: files.id }).from(files)
          .where(and(eq(files.projectId, ticket.projectId), eq(files.id, id))) : [];
        if (!file) throw new AuthError(400, `${f.label} needs an uploaded project image.`);
      }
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
    changed[key] = value;
    if (value === null) delete fields[key];
    else fields[key] = value;
  }
  if (config.fields.length !== byKey.size) await storeSettings(tx, ticket.projectId, config);
  const keys = Object.keys(changed);
  if (!keys.length) return { fields: visibleFields(config, ticket), fieldRevision: ticket.fieldRevision };
  if (JSON.stringify(fields).length > 500_000) throw new AuthError(400, "Ticket fields exceed 500,000 characters. Publish an artifact instead.");
  if (options.dispatchedAt && patch.expectedRevision === undefined) {
    const [conflict] = await tx.select({ fieldRevision: tickets.fieldRevision }).from(tickets)
      .where(and(eq(tickets.id, ticket.id),
        sql`${tickets.fieldsChangedAt} > ${options.dispatchedAt}::timestamptz`,
        sql`${tickets.fieldsChangedRunId} is distinct from ${author.runId}::uuid`)).limit(1);
    if (conflict) throw new AuthError(409, "Fields changed after dispatch. Read them again and supply the current field revision.");
  }
  const fieldRevision = ticket.fieldRevision + 1;
  await tx.update(tickets).set({
    fields, fieldRevision, updatedAt: sql`now()`,
    fieldsChangedAt: sql`clock_timestamp()`, fieldsChangedRunId: author.runId,
  }).where(eq(tickets.id, ticket.id));
  if (!options.initial) await onTicketEvent(tx, "ticket.fields_changed",
    { ...ticket, fieldRevision, changedKeys: keys.join(",") }, options.ancestors);
  return { fields: visibleFields(config, { ...ticket, fields }), fieldRevision };
}
