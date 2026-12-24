import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  actionKey, actionLaunchSchema, grants, ticketActionSchema, addTokenUsage, createBoardSchema, createTicketCommentSchema, createTicketSchema, editBoardSchema, editTicketCommentSchema,
  editTicketSchema, ticketStatusColors, ticketStatusIcons, z, fieldPatch, fieldSettings, fieldSettingsMigrations, fieldSettingsSave,
  type Board, type LockedTicket, type Ticket, type TicketComment, type TicketLock, type TicketRun, type TicketStatus,
  type TicketRunSummary, type TicketType, type TokenUsage,
} from "@flowistry/core";
import { authOf, requirePermission } from "../auth/middleware.js";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { isUniqueViolation } from "../db/errors.js";
import { boards, ticketActions, pipelines, pipelineRuns, ticketComments, ticketStatuses, ticketTypes, tickets, projects, type TicketCommentRow } from "../db/schema/index.js";
import { emit } from "../events/repository.js";
import { onTicketEvent } from "../pipelines/dispatch.js";
import { boardVocabulary } from "./vocabulary.js";
import { ensureDefaultBoard, resolveBoard, toBoard } from "./boards.js";
import { resolveOrganization, resolveProject } from "../orgs/service.js";
import { fieldHistory, users } from "../db/schema/index.js";
import { changeFields, fieldUsage, readSettings, saveSettings, visibleFields } from "./fields.js";
import { getArtifact, listArtifacts, publishArtifact, removeArtifact } from "./artifacts.js";
import { decideApproval, listApprovals } from "./approvals.js";
import { changeTicketAction, hasActions, launchAction, listActions, saveBoardAction, savedAction } from "./actions.js";
import { createTicket } from "./create.js";

const base = "/api/orgs/:org/projects/:project/tickets";
const detail = `${base}/:number`;
const boardsBase = "/api/orgs/:org/projects/:project/boards";
const boardDetail = `${boardsBase}/:boardId`;
const ticketFields = {
  fields: tickets.fields, fieldRevision: tickets.fieldRevision,
  id: tickets.id, boardId: tickets.boardId, number: tickets.number, title: tickets.title,
  description: tickets.description, statusId: tickets.statusId, typeId: tickets.typeId, labels: tickets.labels,
  createdBy: tickets.createdBy, createdAt: tickets.createdAt, updatedAt: tickets.updatedAt,
};

/** Queries that run either on the pool or inside a ticket's own transaction. */
type Query = Pick<Db, "select">;

/**
 * The newest active run holding this ticket, by trigger or explicit link. Used for both
 * the board/ticket lock indicators and enforcement of manual edits and decisions.
 * The outer reference is spelled out: inside this subquery `r` and `p` both have an `id`.
 */
const lockOf = sql<TicketLock | null>`(
  select jsonb_build_object('runId', r.id, 'number', r.number, 'pipelineId', p.id,
    'pipelineName', p.name, 'status', r.status)
    from pipeline_runs r join pipelines p on p.id = r.pipeline_id
   where r.ticket_id = tickets.id and r.prevent_manual_changes
     and r.status in ('queued', 'running')
   order by r.created_at desc limit 1)`;

/** Newest active run linked to the ticket, locking or not, for the board's running badge. */
const activeRunOf = sql<TicketLock | null>`(
  select jsonb_build_object('runId', r.id, 'number', r.number, 'pipelineId', p.id,
    'pipelineName', p.name, 'status', r.status)
    from pipeline_runs r join pipelines p on p.id = r.pipeline_id
   where r.ticket_id = tickets.id and r.status in ('queued', 'running')
   order by r.created_at desc limit 1)`;

// Only the latest version of each open item matters. Keep the documents out of board responses.
const approvalSummary = sql<Required<Ticket>["approvalSummary"]>`(
  select jsonb_build_object(
    'pending', count(*) filter (where item -> 'versions' -> -1 -> 'decision' is null),
    'rejected', count(*) filter (where item -> 'versions' -> -1 -> 'decision' ->> 'action' = 'reject')
  )
  from ticket_approvals a cross join lateral jsonb_array_elements(a.items) as review(item)
  where a.ticket_id = tickets.id and a.status = 'pending'
  having count(*) > 0)`;

/** A ticket as every read returns it: its columns plus whatever run is holding it. */
async function readTicket(q: Query, where: SQL<unknown> | undefined): Promise<LockedTicket> {
  const [row] = await q.select({ ...ticketFields, createdByName: users.name, lockedBy: lockOf, activeRun: activeRunOf })
    .from(tickets).leftJoin(users, eq(users.id, tickets.createdBy)).where(where);
  if (!row) throw new AuthError(404, "Ticket not found.");
  return row;
}

function toComment(row: TicketCommentRow): TicketComment {
  return {
    id: row.id,
    ticketId: row.ticketId,
    body: row.body,
    authorType: row.authorType,
    authorId: row.authorId,
    authorName: row.authorName,
    pipelineId: row.pipelineId,
    runId: row.runId,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

/** Resolves the ticket row behind a scoped detail path, or throws 404. */
async function ticketInScope(q: Pick<Db, "select">, where: SQL<unknown> | undefined): Promise<{ id: string; projectId: string }> {
  const [row] = await q.select({ id: tickets.id, projectId: tickets.projectId }).from(tickets).where(where);
  if (!row) throw new AuthError(404, "Ticket not found.");
  return row;
}

/** Read after acquiring the ticket row lock so a concurrent link or dispatch is visible. */
async function assertUnlocked(q: Query, ticketId: string, what: string) {
  const [row] = await q.select({ lockedBy: lockOf }).from(tickets).where(eq(tickets.id, ticketId));
  const blocker = row?.lockedBy;
  if (blocker)
    throw new AuthError(409, `${what} is locked by ${blocker.pipelineName} Run #${blocker.number} until it finishes.`);
}

const boardQuerySchema = z.object({ boardId: z.uuid().optional() });
const boardIdFromQuery = (query: unknown): string | undefined => boardQuerySchema.parse(query ?? {}).boardId;

/**
 * Boards and tickets. Each project owns boards; statuses, types and tickets belong to one board and
 * vocabulary names are unique per board. Numbers are a per-project sequence assigned under the
 * project row lock, mirroring pipeline run numbering, so `/tickets/:number` stays unambiguous.
 */
export function registerTicketRoutes(app: FastifyInstance, db: Db) {
  const projectOf = async (params: unknown) => {
    const { org, project } = z.object({ org: z.string(), project: z.string() }).parse(params);
    const owner = await resolveOrganization(db, org);
    return await resolveProject(db, owner.id, project);
  };
  const scoped = async (params: unknown) => {
    const { number } = z.object({ number: z.coerce.number().int().positive() }).parse(params);
    const project = await projectOf(params);
    return { project, where: and(eq(tickets.projectId, project.id), eq(tickets.number, number)) };
  };
  const read = { preHandler: requirePermission("project:read") };
  const write = { preHandler: requirePermission("project:write") };
  const author = (user: { id: string; name: string }) => ({
    authorId: user.id, authorName: user.name, pipelineId: null, runId: null,
  });

  const boardActions = `${boardDetail}/actions`;
  const actionBoard = async (params: unknown) => {
    const project = await projectOf(params);
    return resolveBoard(db, project.id, z.object({ boardId: z.uuid() }).parse(params).boardId);
  };
  app.get(`${boardsBase}/action-keys`, read, async req => {
    const project = await projectOf(req.params);
    return db.select({ boardId: boards.id, name: boards.name, key: ticketActions.key }).from(ticketActions)
      .innerJoin(boards, eq(boards.id, ticketActions.boardId)).where(eq(boards.projectId, project.id));
  });
  app.get(boardActions, read, async req => {
    const board = await actionBoard(req.params);
    const rows = await db.select().from(ticketActions).where(eq(ticketActions.boardId, board.id));
    return rows.map(savedAction).sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
  });
  app.put(boardActions, write, async req => {
    const board = await actionBoard(req.params);
    const { action, revision } = z.object({ action: ticketActionSchema, revision: z.uuid().optional() }).parse(req.body);
    return db.transaction(tx => saveBoardAction(tx, board.projectId, board.id, action, revision));
  });
  app.delete(`${boardActions}/:actionId`, write, async req => {
    const board = await actionBoard(req.params);
    const { actionId } = z.object({ actionId: z.uuid() }).parse(req.params);
    const { revision } = z.object({ revision: z.uuid() }).parse(req.body);
    const [row] = await db.delete(ticketActions).where(and(eq(ticketActions.boardId, board.id),
      eq(ticketActions.id, actionId), eq(ticketActions.revision, revision))).returning({ id: ticketActions.id });
    if (!row) throw new AuthError(409, "Action changed or was removed. Reload before deleting.");
    return { status: "ok" };
  });
  const dispatch = { preHandler: [requirePermission("project:read"), requirePermission("task:dispatch")] };
  app.get(`${detail}/actions`, dispatch, async req => {
    const { where } = await scoped(req.params);
    const [ticket] = await db.select().from(tickets).where(where);
    if (!ticket) throw new AuthError(404, "Ticket not found.");
    return listActions(db, ticket, grants(authOf(req).permissions, "run:read"));
  });
  app.put(`${detail}/actions`, write, async req => {
    const { where } = await scoped(req.params);
    const { id: ticketId, projectId } = await ticketInScope(db, where);
    const action = ticketActionSchema.parse(req.body);
    return db.transaction(tx => changeTicketAction(tx, projectId, { operation: "add", ticketId, action }));
  });
  app.delete(`${detail}/actions/:key`, write, async req => {
    const { where } = await scoped(req.params);
    const { id: ticketId, projectId } = await ticketInScope(db, where);
    const { key } = z.object({ key: actionKey }).parse(req.params);
    return db.transaction(tx => changeTicketAction(tx, projectId, { operation: "remove", ticketId, key }));
  });
  app.post(`${detail}/actions/:actionId/runs`, dispatch, async (req, reply) => {
    const { where } = await scoped(req.params);
    const { actionId } = z.object({ actionId: z.uuid() }).parse(req.params);
    const input = actionLaunchSchema.parse(req.body);
    const result = await db.transaction(async tx => {
      const [ticket] = await tx.select().from(tickets).where(where).for("update");
      if (!ticket) throw new AuthError(404, "Ticket not found.");
      await assertUnlocked(tx, ticket.id, "Running an action");
      return launchAction(tx, ticket, actionId, input, authOf(req).user.id);
    });
    return reply.code(202).send(result);
  });

  app.get(`${base}/field-settings`, read, async req => readSettings(db, (await projectOf(req.params)).id));
  app.get(`${base}/field-settings/usage`, read, async req => {
    const project = await projectOf(req.params);
    return fieldUsage(db, project.id, await readSettings(db, project.id));
  });
  app.put(`${base}/field-settings`, write, async req => {
    const project = await projectOf(req.params);
    const input = fieldSettingsSave.parse(req.body);
    const settings = fieldSettings.parse(input);
    const migrations = fieldSettingsMigrations.parse({
      optionRenames: input.optionRenames, clearOptions: input.clearOptions,
    });
    return db.transaction(tx => saveSettings(tx, project.id, settings, author(authOf(req).user), migrations));
  });
  app.patch(`${detail}/fields`, write, async req => {
    const { where } = await scoped(req.params);
    const input = fieldPatch.parse(req.body);
    return db.transaction(async tx => {
      const [ticket] = await tx.select().from(tickets).where(where).for("update");
      if (!ticket) throw new AuthError(404, "Ticket not found.");
      await assertUnlocked(tx, ticket.id, "Editing");
      return changeFields(tx, ticket, input, author(authOf(req).user));
    });
  });
  app.get(`${detail}/fields/history`, read, async req => {
    const ticket = await ticketInScope(db, (await scoped(req.params)).where);
    return db.select().from(fieldHistory).where(eq(fieldHistory.ticketId, ticket.id)).orderBy(desc(fieldHistory.revision));
  });
  app.get(`${detail}/approvals`, read, async req => {
    const ticket = await ticketInScope(db, (await scoped(req.params)).where);
    return listApprovals(db, ticket.id);
  });
  app.post(`${detail}/approvals/:id/decisions`, write, async req => {
    const { where } = await scoped(req.params);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    return db.transaction(async tx => {
      const [ticket] = await tx.select().from(tickets).where(where).for("update");
      if (!ticket) throw new AuthError(404, "Ticket not found.");
      await assertUnlocked(tx, ticket.id, "Review");
      return decideApproval(tx, ticket, id, req.body, authOf(req).user);
    });
  });
  app.get(`${detail}/artifacts`, read, async req => {
    const ticket = await ticketInScope(db, (await scoped(req.params)).where);
    return listArtifacts(db, ticket.id);
  });
  app.post(`${detail}/artifacts`, write, async req => {
    const ticket = await ticketInScope(db, (await scoped(req.params)).where);
    return publishArtifact(db, ticket.id, req.body, author(authOf(req).user));
  });
  app.delete(`${detail}/artifacts/:id`, write, async req => {
    const ticket = await ticketInScope(db, (await scoped(req.params)).where);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    return removeArtifact(db, ticket.id, id);
  });
  app.get(`${detail}/artifacts/:id`, read, async (req, reply) => {
    const ticket = await ticketInScope(db, (await scoped(req.params)).where);
    const file = await getArtifact(db, ticket.id, z.object({ id: z.uuid() }).parse(req.params));
    return reply.type("application/octet-stream").header("x-content-type-options", "nosniff")
      .header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16)}`)}`)
      .send(Buffer.from(file.data, "base64"));
  });

  // ---------- Boards ----------

  const boardScope = async (params: unknown) => {
    const { boardId } = z.object({ boardId: z.uuid() }).parse(params);
    const project = await projectOf(params);
    return { project, boardId, where: and(eq(boards.id, boardId), eq(boards.projectId, project.id)) };
  };

  app.get(boardsBase, read, async req => {
    const project = await projectOf(req.params);
    await ensureDefaultBoard(db, project.id);
    const rows = await db.select().from(boards).where(eq(boards.projectId, project.id))
      .orderBy(asc(boards.createdAt), asc(boards.id));
    const counts = await db.select({ boardId: tickets.boardId, count: sql<number>`count(*)::int` })
      .from(tickets).where(eq(tickets.projectId, project.id)).groupBy(tickets.boardId);
    const byBoard = new Map(counts.map(row => [row.boardId, Number(row.count)]));
    return rows.map(row => toBoard(row, byBoard.get(row.id) ?? 0)) satisfies Board[];
  });

  app.post(boardsBase, write, async req => {
    const input = createBoardSchema.parse(req.body);
    const project = await projectOf(req.params);
    try {
      return await db.transaction(async tx => {
        const [row] = await tx.insert(boards).values({
          projectId: project.id,
          name: input.name,
          description: input.description ?? "",
          icon: input.icon ?? "kanban",
          color: input.color ?? "indigo",
        }).returning();
        if (!row) throw new AuthError(500, "Could not create the board.");
        await boardVocabulary(tx, project.id, row.id, "board.columns");
        await boardVocabulary(tx, project.id, row.id, "board.types");
        return toBoard(row, 0);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new AuthError(409, "A board with that name already exists in this project.");
      throw err;
    }
  });

  app.patch(boardDetail, write, async req => {
    const input = editBoardSchema.parse(req.body);
    const { project, boardId, where } = await boardScope(req.params);
    try {
      const [row] = await db.update(boards)
        .set({
          ...(input.name !== undefined && { name: input.name }),
          ...(input.description !== undefined && { description: input.description }),
          ...(input.icon !== undefined && { icon: input.icon }),
          ...(input.color !== undefined && { color: input.color }),
          updatedAt: new Date(),
        })
        .where(where).returning();
      if (!row) throw new AuthError(404, "Board not found.");
      const [count] = await db.select({ value: sql<number>`count(*)::int` }).from(tickets)
        .where(and(eq(tickets.boardId, boardId), eq(tickets.projectId, project.id)));
      return toBoard(row, Number(count?.value ?? 0));
    } catch (err) {
      if (isUniqueViolation(err)) throw new AuthError(409, "A board with that name already exists in this project.");
      throw err;
    }
  });

  app.delete(boardDetail, write, async (req): Promise<{ status: "ok" }> => {
    const { project, boardId, where } = await boardScope(req.params);
    return db.transaction(async tx => {
      // Serialize with ticket creation, which takes the same project lock before inserting.
      await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, project.id)).for("update");
      const [used] = await tx.select({ count: sql<number>`count(*)::int` }).from(tickets)
        .where(and(eq(tickets.boardId, boardId), eq(tickets.projectId, project.id)));
      if ((used?.count ?? 0) > 0)
        throw new AuthError(409, `Move or delete its ${used?.count} ticket(s) before deleting this board.`);
      const [total] = await tx.select({ count: sql<number>`count(*)::int` }).from(boards)
        .where(eq(boards.projectId, project.id));
      if (Number(total?.count ?? 0) <= 1)
        throw new AuthError(409, "A project needs at least one board.");
      const [row] = await tx.delete(boards).where(where).returning({ id: boards.id });
      if (!row) throw new AuthError(404, "Board not found.");
      return { status: "ok" as const };
    });
  });

  // ---------- Board vocabulary ----------

  app.get(`${base}/statuses`, read, async req => {
    const project = await projectOf(req.params);
    const board = await resolveBoard(db, project.id, boardIdFromQuery(req.query));
    return boardVocabulary(db, project.id, board.id, "board.columns");
  });

  const statusDetail = `${base}/statuses/:statusId`;
  const statusScope = async (params: unknown) => {
    const { statusId } = z.object({ statusId: z.uuid() }).parse(params);
    const project = await projectOf(params);
    return { statusId, project, where: and(eq(ticketStatuses.id, statusId), eq(ticketStatuses.projectId, project.id)) };
  };
  app.post(`${base}/statuses`, write, async req => {
    const input = z.object({
      name: z.string().trim().min(1).max(40),
      icon: z.enum(ticketStatusIcons).default("circle-dashed"),
      color: z.enum(ticketStatusColors).default("slate"),
    }).parse(req.body);
    const project = await projectOf(req.params);
    const board = await resolveBoard(db, project.id, boardIdFromQuery(req.query));
    return db.transaction(async tx => {
      await boardVocabulary(tx, project.id, board.id, "board.columns");
      const next = await tx.select({ next: sql<number>`coalesce(max(${ticketStatuses.sortOrder}), 0) + 1` })
        .from(ticketStatuses).where(eq(ticketStatuses.boardId, board.id));
      const [row] = await tx.insert(ticketStatuses).values({
        projectId: project.id, boardId: board.id, name: input.name, icon: input.icon, color: input.color,
        sortOrder: next[0]?.next ?? 1,
      }).onConflictDoNothing().returning();
      if (!row) throw new AuthError(409, "A column with that name already exists on this board.");
      return row satisfies TicketStatus;
    });
  });

  app.patch(statusDetail, write, async req => {
    const input = z.object({
      name: z.string().trim().min(1).max(40).optional(),
      icon: z.enum(ticketStatusIcons).optional(),
      color: z.enum(ticketStatusColors).optional(),
      sortOrder: z.number().int().optional(),
    }).refine(v => Object.keys(v).length > 0, "Supply at least one field.").parse(req.body);
    const { where } = await statusScope(req.params);
    try {
      const [row] = await db.update(ticketStatuses).set(input).where(where).returning();
      if (!row) throw new AuthError(404, "Status not found.");
      return row satisfies TicketStatus;
    } catch (err) {
      if (isUniqueViolation(err)) throw new AuthError(409, "A column with that name already exists on this board.");
      throw err;
    }
  });

  app.delete(statusDetail, write, async req => {
    const { statusId, project, where } = await statusScope(req.params);
    const [used] = await db.select({ count: sql<number>`count(*)::int` }).from(tickets)
      .where(and(eq(tickets.statusId, statusId), eq(tickets.projectId, project.id)));
    if ((used?.count ?? 0) > 0) throw new AuthError(409, `Move or delete its ${used?.count} ticket(s) first.`);
    const [row] = await db.delete(ticketStatuses).where(where).returning({ id: ticketStatuses.id });
    if (!row) throw new AuthError(404, "Status not found.");
    return { status: "ok" as const };
  });

  app.get(`${base}/types`, read, async req => {
    const project = await projectOf(req.params);
    const board = await resolveBoard(db, project.id, boardIdFromQuery(req.query));
    return boardVocabulary(db, project.id, board.id, "board.types");
  });

  const typeDetail = `${base}/types/:typeId`;
  const typeScope = async (params: unknown) => {
    const { typeId } = z.object({ typeId: z.uuid() }).parse(params);
    const project = await projectOf(params);
    return { typeId, project, where: and(eq(ticketTypes.id, typeId), eq(ticketTypes.projectId, project.id)) };
  };

  app.post(`${base}/types`, write, async req => {
    const input = z.object({
      name: z.string().trim().min(1).max(40),
      icon: z.enum(ticketStatusIcons).default("circle-dot"),
      color: z.enum(ticketStatusColors).default("slate"),
    }).parse(req.body);
    const project = await projectOf(req.params);
    const board = await resolveBoard(db, project.id, boardIdFromQuery(req.query));
    return db.transaction(async tx => {
      await boardVocabulary(tx, project.id, board.id, "board.types");
      const next = await tx.select({ next: sql<number>`coalesce(max(${ticketTypes.sortOrder}), 0) + 1` })
        .from(ticketTypes).where(eq(ticketTypes.boardId, board.id));
      const [row] = await tx.insert(ticketTypes).values({
        projectId: project.id, boardId: board.id, name: input.name, icon: input.icon, color: input.color,
        sortOrder: next[0]?.next ?? 1,
      }).onConflictDoNothing().returning();
      if (!row) throw new AuthError(409, "A type with that name already exists on this board.");
      return row satisfies TicketType;
    });
  });

  app.patch(typeDetail, write, async req => {
    const input = z.object({
      name: z.string().trim().min(1).max(40).optional(),
      icon: z.enum(ticketStatusIcons).optional(),
      color: z.enum(ticketStatusColors).optional(),
      sortOrder: z.number().int().optional(),
    }).refine(v => Object.keys(v).length > 0, "Supply at least one field.").parse(req.body);
    const { where } = await typeScope(req.params);
    try {
      const [row] = await db.update(ticketTypes).set(input).where(where).returning();
      if (!row) throw new AuthError(404, "Type not found.");
      return row satisfies TicketType;
    } catch (err) {
      if (isUniqueViolation(err)) throw new AuthError(409, "A type with that name already exists on this board.");
      throw err;
    }
  });

  app.delete(typeDetail, write, async req => {
    const { typeId, project, where } = await typeScope(req.params);
    const [used] = await db.select({ count: sql<number>`count(*)::int` }).from(tickets)
      .where(and(eq(tickets.typeId, typeId), eq(tickets.projectId, project.id)));
    if ((used?.count ?? 0) > 0) throw new AuthError(409, `Reclassify its ${used?.count} ticket(s) first.`);
    const [row] = await db.delete(ticketTypes).where(where).returning({ id: ticketTypes.id });
    if (!row) throw new AuthError(404, "Type not found.");
    return { status: "ok" as const };
  });

  // ---------- Tickets ----------

  app.get(base, read, async req => {
    const project = await projectOf(req.params);
    const board = await resolveBoard(db, project.id, boardIdFromQuery(req.query));
    const rows = await db.select({ ...ticketFields, lockedBy: lockOf, activeRun: activeRunOf, approvalSummary, hasActions }).from(tickets)
      .where(and(eq(tickets.projectId, project.id), eq(tickets.boardId, board.id)))
      .orderBy(asc(tickets.number)).limit(500);
    const config = await readSettings(db, project.id);
    return rows.map(row => ({ ...row, fields: visibleFields(config, row) })) satisfies LockedTicket[];
  });

  app.post(base, write, async req => {
    const input = createTicketSchema.parse(req.body);
    const project = await projectOf(req.params);
    return db.transaction(async tx => {
      const row = await createTicket(tx, project.id, input, author(authOf(req).user));
      return await readTicket(tx, eq(tickets.id, row.id)) satisfies LockedTicket;
    });
  });

  app.get(detail, read, async req => {
    const { where } = await scoped(req.params);
    return await readTicket(db, where);
  });

  /** Recent linked runs, optionally with usage across all pipelines for this ticket. */
  app.get(`${detail}/runs`, { preHandler: [requirePermission("project:read"), requirePermission("run:read")] }, async req => {
    const { project, where } = await scoped(req.params);
    const { includeUsage } = z.object({ includeUsage: z.enum(["true", "false"]).optional() }).parse(req.query);
    const [ticket] = await db.select({ id: tickets.id }).from(tickets).where(where);
    if (!ticket) throw new AuthError(404, "Ticket not found.");
    const linked = and(eq(pipelineRuns.ticketId, ticket.id), eq(pipelines.projectId, project.id));
    const rows = await db.select({
      id: pipelineRuns.id, number: pipelineRuns.number, pipelineId: pipelines.id, pipelineName: pipelines.name,
      actionLabel: pipelineRuns.actionLabel, status: pipelineRuns.status, sourceEvent: pipelineRuns.sourceEvent, currentNode: pipelineRuns.currentNode,
      preventManualChanges: pipelineRuns.preventManualChanges,
      createdAt: pipelineRuns.createdAt, startedAt: pipelineRuns.startedAt, finishedAt: pipelineRuns.finishedAt,
      error: pipelineRuns.error,
    }).from(pipelineRuns).innerJoin(pipelines, eq(pipelines.id, pipelineRuns.pipelineId))
      .where(linked)
      .orderBy(desc(pipelineRuns.createdAt)).limit(20);
    if (includeUsage !== "true") return rows satisfies TicketRun[];

    // Extract only the counters, never the prompts, tool traces or outputs of historical runs.
    const history = await db.select({
      pipelineId: pipelineRuns.pipelineId,
      counters: sql<TokenUsage[]>`jsonb_path_query_array(${pipelineRuns.results}, '$[*].usage')`,
    }).from(pipelineRuns).innerJoin(pipelines, eq(pipelines.id, pipelineRuns.pipelineId)).where(linked);
    let usage: TokenUsage | undefined;
    for (const run of history) {
      for (const counter of run.counters) usage = addTokenUsage(usage, counter);
    }
    return {
      runs: rows, runCount: history.length,
      pipelineCount: new Set(history.map(run => run.pipelineId)).size, usage: usage ?? null,
    } satisfies TicketRunSummary;
  });

  app.patch(detail, write, async req => {
    const input = editTicketSchema.parse(req.body);
    const { project, where } = await scoped(req.params);
    return db.transaction(async tx => {
      // The ticket row lock first: it serialises this change against any dispatch of its own runs.
      const [prior] = await tx.select()
        .from(tickets).where(where).for("update");
      if (!prior) throw new AuthError(404, "Ticket not found.");
      await assertUnlocked(tx, prior.id, "Editing");
      if (input.statusId !== undefined) {
        const [ok] = await tx.select({ id: ticketStatuses.id }).from(ticketStatuses)
          .where(and(eq(ticketStatuses.id, input.statusId), eq(ticketStatuses.projectId, project.id),
            eq(ticketStatuses.boardId, prior.boardId)));
        if (!ok) throw new AuthError(400, "That status belongs to another board.");
      }
      if (input.typeId !== undefined) {
        const [ok] = await tx.select({ id: ticketTypes.id }).from(ticketTypes)
          .where(and(eq(ticketTypes.id, input.typeId), eq(ticketTypes.projectId, project.id),
            eq(ticketTypes.boardId, prior.boardId)));
        if (!ok) throw new AuthError(400, "That type belongs to another board.");
      }
      const event = input.statusId !== undefined && prior.statusId !== input.statusId ? "ticket.moved" : "ticket.updated";
      const { fields, expectedRevision, ...changes } = input;
      const [row] = await tx.update(tickets)
        .set({ ...changes, updatedAt: sql`now()` }).where(where).returning();
      if (!row) throw new AuthError(404, "Ticket not found.");
      if (fields || prior.typeId !== row.typeId)
        await changeFields(tx, row, { values: fields ?? {}, expectedRevision }, author(authOf(req).user), { previousType: prior.typeId });
      await emit(tx, {
        entityType: "project", entityId: project.id,
        type: event,
        payload: { ticketId: row.id, number: row.number, statusId: row.statusId, boardId: row.boardId },
      });
      await onTicketEvent(tx, event, row);
      return await readTicket(tx, eq(tickets.id, row.id)) satisfies LockedTicket;
    });
  });

  app.delete(detail, write, async req => {
    const { project, where } = await scoped(req.params);
    return db.transaction(async tx => {
      const [prior] = await tx.select({ id: tickets.id }).from(tickets).where(where).for("update");
      if (!prior) throw new AuthError(404, "Ticket not found.");
      await assertUnlocked(tx, prior.id, "Deleting");
      const [row] = await tx.delete(tickets).where(where).returning();
      if (!row) throw new AuthError(404, "Ticket not found.");
      await emit(tx, {
        entityType: "project", entityId: project.id, type: "ticket.deleted",
        payload: { ticketId: row.id, number: row.number, boardId: row.boardId },
      });
      await onTicketEvent(tx, "ticket.deleted", row);
      return { status: "ok" as const };
    });
  });

  // ---------- Ticket comments ----------

  app.get(`${detail}/comments`, read, async (req): Promise<TicketComment[]> => {
    const { where } = await scoped(req.params);
    const ticket = await ticketInScope(db, where);
    const rows = await db.select().from(ticketComments)
      .where(and(eq(ticketComments.projectId, ticket.projectId), eq(ticketComments.ticketId, ticket.id)))
      .orderBy(asc(ticketComments.createdAt), asc(ticketComments.id)).limit(500);
    return rows.map(toComment);
  });

  /** Manual comments are allowed even while a run holds the ticket: comments are a conversation. */
  app.post(`${detail}/comments`, write, async (req): Promise<TicketComment> => {
    const input = createTicketCommentSchema.parse(req.body);
    const { where } = await scoped(req.params);
    const ticket = await ticketInScope(db, where);
    const user = authOf(req).user;
    const [row] = await db.insert(ticketComments).values({
      projectId: ticket.projectId,
      ticketId: ticket.id,
      authorType: "user",
      authorId: user.id,
      authorName: user.name,
      body: input.body,
    }).returning();
    if (!row) throw new AuthError(500, "Could not add the comment.");
    return toComment(row);
  });

  const ownComment = (comment: TicketCommentRow, userId: string): void => {
    if (comment.authorType !== "user" || comment.authorId !== userId)
      throw new AuthError(403, "Only the author can change a manual comment; pipeline comments are read-only.");
  };
  const findComment = async (params: unknown) => {
    const { commentId } = z.object({ commentId: z.uuid() }).parse(params);
    const { where } = await scoped(params);
    const ticket = await ticketInScope(db, where);
    const [comment] = await db.select().from(ticketComments)
      .where(and(eq(ticketComments.id, commentId), eq(ticketComments.projectId, ticket.projectId),
        eq(ticketComments.ticketId, ticket.id))).limit(1);
    if (!comment) throw new AuthError(404, "Comment not found.");
    return { ticket, comment };
  };

  app.patch(`${detail}/comments/:commentId`, write, async (req): Promise<TicketComment> => {
    const input = editTicketCommentSchema.parse(req.body);
    const { comment } = await findComment(req.params);
    const user = authOf(req).user;
    ownComment(comment, user.id);
    const [row] = await db.update(ticketComments)
      .set({ body: input.body, updatedAt: sql`now()` })
      .where(eq(ticketComments.id, comment.id)).returning();
    if (!row) throw new AuthError(404, "Comment not found.");
    return toComment(row);
  });

  app.delete(`${detail}/comments/:commentId`, write, async (req): Promise<{ status: "ok" }> => {
    const { comment } = await findComment(req.params);
    const user = authOf(req).user;
    ownComment(comment, user.id);
    const [row] = await db.delete(ticketComments).where(eq(ticketComments.id, comment.id)).returning({ id: ticketComments.id });
    if (!row) throw new AuthError(404, "Comment not found.");
    return { status: "ok" as const };
  });
}
