import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { createPipelineSchema, editPipelineSchema, executionOrder, favoritePipelineSchema, grants, isTicketSource, migrateGraph, movePipelineSchema, normalizeRunValues, positionPipelineSchema, resolveInputNodeRef, runEntry, sampleGraph, startRunSchema, triggerFields, z, type BoardLookupKind, type Graph, type GraphNode, type LatestRun, type PipelineRunDetail } from "@flowistry/core";
import { cleanupUnreferencedFiles, fileIdsIn } from "../files/references.js";
import { prunePipelineRuns } from "./retention.js";
import { isDeepStrictEqual } from "node:util";
import { runTokenUsage, ticketSnapshotGraph } from "@flowistry/core";
import { enqueueRun } from "./dispatch.js";
import { boardVocabulary } from "../tickets/vocabulary.js";
import { ensureDefaultBoard, resolveBoard } from "../tickets/boards.js";
import { authOf, requirePermission } from "../auth/middleware.js";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { boards, modelHttpChunks, modelHttpRequests, pipelineFolders, pipelines, pipelineRuns, runArtifacts, runMetricSamples, tickets, users } from "../db/schema/index.js";
import { emit } from "../events/repository.js";
import { resolveOrganization, resolveProject } from "../orgs/service.js";
import { listPipelineToolDefinitions, validatePipelineToolPresets } from "./tool-presets.js";

const base = "/api/orgs/:org/projects/:project/pipelines";
const detail = `${base}/:id`;
const summary = { id: pipelines.id, name: pipelines.name, icon: pipelines.icon, color: pipelines.color, revision: pipelines.revision, state: pipelines.state, folderId: pipelines.folderId, favorite: pipelines.favorite, sortOrder: pipelines.sortOrder, runRetention: pipelines.runRetention };
const runFields = {
  id: pipelineRuns.id, number: pipelineRuns.number, revision: pipelineRuns.revision, input: pipelineRuns.input,
  values: pipelineRuns.values, inputNodeId: pipelineRuns.inputNodeId,
  actionLabel: pipelineRuns.actionLabel, sourceEvent: pipelineRuns.sourceEvent, ticketId: pipelineRuns.ticketId,
  currentNode: pipelineRuns.currentNode, startedAt: pipelineRuns.startedAt,
  finishedAt: pipelineRuns.finishedAt, createdAt: pipelineRuns.createdAt, status: pipelineRuns.status,
  error: pipelineRuns.error, results: pipelineRuns.results,
  workspace: pipelineRuns.workspace, runnerId: pipelineRuns.runnerId, runnerImageDigest: pipelineRuns.runnerImageDigest,
};

function validate(graph: Graph, complete: boolean) {
  try { executionOrder(graph, complete); }
  catch (err) { throw new AuthError(400, err instanceof Error ? err.message : "Invalid graph."); }
}

function validateAutomaticTrigger(pipeline: typeof pipelines.$inferSelect, permissions: string[]) {
  const graph = migrateGraph(pipeline.graph);
  if (pipeline.state !== "enabled" || !graph.nodes.some(n => isTicketSource(n.kind))) return;
  if (!grants(permissions, "task:dispatch") || !grants(permissions, "project:read"))
    throw new AuthError(403, "Enabling an automatic trigger requires permission to run this pipeline.");
  validate(graph, true);
}

/** Newest run per pipeline, for the list view's status column. */
async function latestRuns(db: Db, ids: string[]): Promise<Map<string, LatestRun>> {
  if (ids.length === 0) return new Map();
  const rows = await db.select({
    pipelineId: pipelineRuns.pipelineId, id: pipelineRuns.id, number: pipelineRuns.number,
    status: pipelineRuns.status, createdAt: pipelineRuns.createdAt,
    startedAt: pipelineRuns.startedAt, finishedAt: pipelineRuns.finishedAt,
  }).from(pipelineRuns)
    .where(and(inArray(pipelineRuns.pipelineId, ids), sql`${pipelineRuns.number} = (
      select max(r2.number) from pipeline_runs r2 where r2.pipeline_id = ${pipelineRuns.pipelineId})`));
  return new Map(rows.map(row => [row.pipelineId, {
    id: row.id, number: row.number, status: row.status, createdAt: row.createdAt,
    startedAt: row.startedAt, finishedAt: row.finishedAt,
  }]));
}

export function registerPipelineRoutes(app: FastifyInstance, db: Db) {
  const projectId = async (params: unknown) => {
    const { org, project } = z.object({ org: z.string(), project: z.string() }).parse(params);
    const owner = await resolveOrganization(db, org);
    return (await resolveProject(db, owner.id, project)).id;
  };
  const scope = async (params: unknown, ownerId?: string) => {
    const { id } = z.object({ id: z.uuid() }).parse(params);
    return and(eq(pipelines.projectId, ownerId ?? await projectId(params)), eq(pipelines.id, id));
  };
  const read = { preHandler: requirePermission("project:read") };
  const write = { preHandler: requirePermission("project:write") };
  app.get("/api/orgs/:org/projects/:project/pipeline-tools", read, async req => {
    const owner = await projectId(req.params);
    return listPipelineToolDefinitions(db, owner);
  });
  app.get(base, read, async req => {
    const rows = await db.select(summary).from(pipelines)
      .where(eq(pipelines.projectId, await projectId(req.params)))
      .orderBy(asc(pipelines.sortOrder), asc(pipelines.name), asc(pipelines.id));
    const latest = await latestRuns(db, rows.map(row => row.id));
    return rows.map(row => ({ ...row, latestRun: latest.get(row.id) ?? null }));
  });

  app.post(base, write, async req => {
    const { name, state, folderId, icon, color, runRetention } = createPipelineSchema.parse(req.body);
    const owner = await projectId(req.params);
    return db.transaction(async tx => {
      const targetFolder = folderId ?? null;
      if (targetFolder !== null) {
        const [folder] = await tx.select({ id: pipelineFolders.id }).from(pipelineFolders)
          .where(and(eq(pipelineFolders.id, targetFolder), eq(pipelineFolders.projectId, owner)));
        if (!folder) throw new AuthError(400, "Folder not found in this project.");
      }
      const siblings = await tx.select({ sortOrder: pipelines.sortOrder }).from(pipelines)
        .where(and(eq(pipelines.projectId, owner), targetFolder === null ? isNull(pipelines.folderId) : eq(pipelines.folderId, targetFolder)));
      const sortOrder = siblings.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;
      const [row] = await tx.insert(pipelines).values({
        name, state, projectId: owner, folderId: targetFolder, sortOrder, graph: sampleGraph(),
        icon: icon ?? "zap", color: color ?? "indigo", runRetention: runRetention ?? 0,
      }).returning();
      await emit(tx, { entityType: "project", entityId: owner, type: "pipeline.created", payload: { pipelineId: row!.id } });
      return row;
    });
  });
  app.get(detail, read, async req => {
    const [row] = await db.select().from(pipelines).where(await scope(req.params));
    if (!row) throw new AuthError(404, "Pipeline not found.");
    return { ...row, graph: migrateGraph(row.graph) };
  });
  app.patch(detail, write, async req => {
    const parsed = editPipelineSchema.parse(req.body);
    const { name, revision, state, icon, color, runRetention, toolPresets } = parsed;
    const graph = parsed.graph === undefined ? undefined : migrateGraph(parsed.graph);
    const auth = authOf(req);
    const changesExecution = graph !== undefined || state !== undefined;
    if (graph) validate(graph, false);
    const project = await projectId(req.params);
    const where = await scope(req.params, project);
    const [current] = await db.select().from(pipelines).where(where);
    if (!current) throw new AuthError(409, "Pipeline changed or was removed. Reload before saving.");
    if (graph !== undefined || toolPresets !== undefined) {
      await validatePipelineToolPresets(db, project, graph ?? migrateGraph(current.graph),
        toolPresets ?? current.toolPresets ?? [], current.id);
    }
    return db.transaction(async tx => {
      // Validate board selections and vocabulary before locking the pipeline, in ticket creation's lock order.
      if (graph) {
        const knownBoards = new Set((await tx.select({ id: boards.id }).from(boards)
          .where(eq(boards.projectId, project))).map(row => row.id));
        for (const node of graph.nodes) {
          if (node.boardId !== undefined && !knownBoards.has(node.boardId))
            throw new AuthError(400, "A selected board does not exist in this project. Choose another board.");
        }
        const vocabCache = new Map<string, Set<string>>();
        const vocabFor = async (boardId: string | undefined, kind: BoardLookupKind) => {
          const board = await resolveBoard(tx, project, boardId);
          const key = `${board.id}:${kind}`;
          let ids = vocabCache.get(key);
          if (ids === undefined) {
            ids = new Set((await boardVocabulary(tx, project, board.id, kind)).map(entry => entry.id));
            vocabCache.set(key, ids);
          }
          return ids;
        };
        const allVocab = async (kind: BoardLookupKind) => {
          await ensureDefaultBoard(tx, project);
          const allBoards = await tx.select({ id: boards.id }).from(boards).where(eq(boards.projectId, project));
          const ids = new Set<string>();
          for (const board of allBoards) for (const id of await vocabFor(board.id, kind)) ids.add(id);
          return ids;
        };
        for (const node of graph.nodes) {
          if (node.boardEntryId) {
            const kind: BoardLookupKind = node.kind === "board.columns" ? "board.columns" : "board.types";
            const ids = await vocabFor(node.boardId, kind);
            if (!ids.has(node.boardEntryId))
              throw new AuthError(400, "A selected board entry does not exist on this board. Choose another entry.");
          }
          if (node.kind === "ticket.any") {
            if (node.typeIds?.length) {
              const ids = node.boardId ? await vocabFor(node.boardId, "board.types") : await allVocab("board.types");
              if (node.typeIds.some(id => !ids.has(id)))
                throw new AuthError(400, "A trigger's selected ticket type no longer exists on its board. Choose again.");
            }
            if (node.statusIds?.length) {
              const ids = node.boardId ? await vocabFor(node.boardId, "board.columns") : await allVocab("board.columns");
              if (node.statusIds.some(id => !ids.has(id)))
                throw new AuthError(400, "A trigger's selected column no longer exists on its board. Choose again.");
            }
          }
        }
      }
      const [row] = await tx.update(pipelines).set({ name, graph, state, icon, color, toolPresets,
        ...(runRetention !== undefined && { runRetention }),
        ...(changesExecution && { automatedBy: auth.user.id }), revision: sql`${pipelines.revision} + 1` })
        .where(and(where, eq(pipelines.revision, revision))).returning();
      if (!row) throw new AuthError(409, "Pipeline changed or was removed. Reload before saving.");
      if (changesExecution) validateAutomaticTrigger(row, auth.permissions);
      if (runRetention !== undefined) await prunePipelineRuns(tx, row);
      await emit(tx, { entityType: "project", entityId: row.projectId, type: "pipeline.updated", payload: { pipelineId: row.id, revision: row.revision } });
      return row;
    });
  });
  const logsBase = "/api/orgs/:org/projects/:project/run-logs";
  app.get(logsBase, { preHandler: [requirePermission("project:read"), requirePermission("run:read")] }, async req => {
    const owner = await projectId(req.params);
    const rows = await db.select({
      id: pipelineRuns.id, pipelineId: pipelineRuns.pipelineId, pipelineName: pipelines.name,
      number: pipelineRuns.number, status: pipelineRuns.status, sourceEvent: pipelineRuns.sourceEvent,
      createdAt: pipelineRuns.createdAt, startedAt: pipelineRuns.startedAt, finishedAt: pipelineRuns.finishedAt,
      error: pipelineRuns.error, log: pipelineRuns.runnerLog,
    }).from(pipelineRuns).innerJoin(pipelines, eq(pipelineRuns.pipelineId, pipelines.id))
      .where(eq(pipelines.projectId, owner))
      .orderBy(desc(pipelineRuns.createdAt), desc(pipelineRuns.id)).limit(50);
    return rows;
  });

  app.put(`${detail}/folder`, write, async req => {
    const input = movePipelineSchema.parse(req.body);
    const project = await projectId(req.params);
    const where = await scope(req.params, project);
    return db.transaction(async tx => {
      const [existing] = await tx.select({ id: pipelines.id }).from(pipelines).where(where);
      if (!existing) throw new AuthError(404, "Pipeline not found.");
      if (input.folderId !== null) {
        const [folder] = await tx.select({ id: pipelineFolders.id }).from(pipelineFolders)
          .where(and(eq(pipelineFolders.id, input.folderId), eq(pipelineFolders.projectId, project)));
        if (!folder) throw new AuthError(400, "Folder not found in this project.");
      }
      const siblings = await tx.select({ sortOrder: pipelines.sortOrder }).from(pipelines)
        .where(and(eq(pipelines.projectId, project), input.folderId === null ? isNull(pipelines.folderId) : eq(pipelines.folderId, input.folderId)));
      const sortOrder = siblings.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;
      await tx.update(pipelines).set({ folderId: input.folderId, sortOrder }).where(where);
      await emit(tx, { entityType: "project", entityId: project, type: "pipeline.updated", payload: { pipelineId: existing.id, folderId: input.folderId } });
      return { status: "ok" as const };
    });
  });
  app.put(`${detail}/position`, write, async req => {
    const input = positionPipelineSchema.parse(req.body);
    const project = await projectId(req.params);
    const where = await scope(req.params, project);
    return db.transaction(async tx => {
      const [target] = await tx.select({ id: pipelines.id }).from(pipelines).where(where).for("update");
      if (!target) throw new AuthError(404, "Pipeline not found.");
      if (input.folderId !== null) {
        const [folder] = await tx.select({ id: pipelineFolders.id }).from(pipelineFolders)
          .where(and(eq(pipelineFolders.id, input.folderId), eq(pipelineFolders.projectId, project)));
        if (!folder) throw new AuthError(400, "Folder not found in this project.");
      }
      if (input.beforeId === target.id || input.afterId === target.id) {
        throw new AuthError(400, "A pipeline cannot be positioned relative to itself.");
      }
      const rows = await tx.select({ id: pipelines.id, folderId: pipelines.folderId }).from(pipelines)
        .where(eq(pipelines.projectId, project))
        .orderBy(asc(pipelines.sortOrder), asc(pipelines.name), asc(pipelines.id));
      const order = rows.filter(row => row.folderId === input.folderId && row.id !== target.id).map(row => row.id);
      let index = order.length;
      if (input.beforeId !== undefined && input.beforeId !== null) {
        const at = order.indexOf(input.beforeId);
        if (at < 0) throw new AuthError(400, "Reference pipeline was not found in the target folder.");
        index = at;
      } else if (input.afterId !== undefined && input.afterId !== null) {
        const at = order.indexOf(input.afterId);
        if (at < 0) throw new AuthError(400, "Reference pipeline was not found in the target folder.");
        index = at + 1;
      }
      order.splice(index, 0, target.id);
      for (let i = 0; i < order.length; i += 1) {
        const id = order[i]!;
        if (id === target.id) {
          await tx.update(pipelines).set({ folderId: input.folderId, sortOrder: i }).where(eq(pipelines.id, id));
        } else {
          await tx.update(pipelines).set({ sortOrder: i }).where(eq(pipelines.id, id));
        }
      }
      await emit(tx, { entityType: "project", entityId: project, type: "pipeline.updated", payload: { pipelineId: target.id, folderId: input.folderId, sortOrder: index } });
      return { status: "ok" as const };
    });
  });
  app.post(`${detail}/favorite`, write, async req => {
    const input = favoritePipelineSchema.parse(req.body);
    const project = await projectId(req.params);
    const where = await scope(req.params, project);
    const [row] = await db.update(pipelines).set({ favorite: input.favorite }).where(where)
      .returning({ id: pipelines.id });
    if (!row) throw new AuthError(404, "Pipeline not found.");
    await emit(db, { entityType: "project", entityId: project, type: "pipeline.updated", payload: { pipelineId: row.id, favorite: input.favorite } });
    return { status: "ok" as const };
  });
  app.delete(detail, write, async req => {
    const { revision } = z.object({ revision: z.number().int().positive() }).parse(req.body);
    const where = await scope(req.params);
    return db.transaction(async tx => {
      const [existing] = await tx.select({ id: pipelines.id, graph: pipelines.graph }).from(pipelines).where(where).limit(1);
      if (!existing) throw new AuthError(409, "Pipeline changed or was removed. Reload before deleting.");
      const runs = await tx.select({ input: pipelineRuns.input, values: pipelineRuns.values }).from(pipelineRuns)
        .where(eq(pipelineRuns.pipelineId, existing.id));
      const [row] = await tx.delete(pipelines).where(and(where, eq(pipelines.revision, revision))).returning();
      if (!row) throw new AuthError(409, "Pipeline changed or was removed. Reload before deleting.");
      const candidates = fileIdsIn(JSON.stringify(existing.graph),
        ...runs.flatMap(run => [run.input, run.values === null ? "" : JSON.stringify(run.values)]));
      await cleanupUnreferencedFiles(tx, row.projectId, candidates);
      await emit(tx, { entityType: "project", entityId: row.projectId, type: "pipeline.deleted", payload: { pipelineId: row.id } });
      return { status: "ok" };
    });
  });
  app.post(`${detail}/runs`, { preHandler: [requirePermission("project:read"), requirePermission("task:dispatch")] }, async (req, reply) => {
    const { requestId, revision, input, values, inputNodeId } = startRunSchema.parse(req.body);
    const where = await scope(req.params);
    const requestedBy = authOf(req).user.id;
    const run = await db.transaction(async tx => {
      // Row lock serializes dispatches per pipeline, keeping run numbering gap-free.
      const [row] = await tx.select().from(pipelines).where(where).for("update");
      if (!row) throw new AuthError(404, "Pipeline not found.");
      const graph = migrateGraph(row.graph);
      let selectedInput: GraphNode | undefined;
      if (inputNodeId !== undefined) {
        try { selectedInput = resolveInputNodeRef(graph, inputNodeId); }
        catch (err) { throw new AuthError(400, err instanceof Error ? err.message : "Invalid input node."); }
      }
      // Typed run inputs come from the selected Pipeline input node's fields; plain graphs take one text.
      const fields = triggerFields(selectedInput ?? runEntry(graph));
      const resolvedInputNodeId = selectedInput?.id ?? null;
      let inputText = input ?? "";
      let valueMap: Record<string, string> | null = null;
      try {
        if (fields.length > 0) {
          valueMap = normalizeRunValues(fields, values ?? {});
          inputText = (valueMap[fields[0]!.name] ?? "").slice(0, 4000);
        } else if (input === undefined) throw new Error("This pipeline takes field values, not text.");
      } catch (err) { throw new AuthError(400, err instanceof Error ? err.message : "Invalid run values."); }
      const priorRequest = async () => {
        const [prior] = await tx.select({
          id: pipelineRuns.id, input: pipelineRuns.input, values: pipelineRuns.values, revision: pipelineRuns.revision,
          inputNodeId: pipelineRuns.inputNodeId,
        })
          .from(pipelineRuns).where(and(eq(pipelineRuns.id, requestId), eq(pipelineRuns.pipelineId, row.id),
            eq(pipelineRuns.requestedBy, requestedBy)));
        if (prior && (prior.input !== inputText || prior.revision !== revision
          || !isDeepStrictEqual(prior.values ?? null, valueMap)
          || (prior.inputNodeId ?? null) !== resolvedInputNodeId))
          throw new AuthError(409, "Run request ID is already in use.");
        return prior && { id: prior.id };
      };
      const previous = await priorRequest();
      if (previous) return previous;
      if (row.state !== "enabled") throw new AuthError(409, "Enable this pipeline before starting a run.");
      if (row.revision !== revision) throw new AuthError(409, "Pipeline changed. Reload before running.");
      validate(graph, true);
      // A manual run naming one of this project's tickets belongs to it on the ticket page too.
      const named = valueMap?.ticketId;
      let ticketId: string | null = null;
      if (named !== undefined && z.uuid().safeParse(named).success) {
        const [ticket] = await tx.select({ id: tickets.id }).from(tickets)
          .where(and(eq(tickets.id, named), eq(tickets.projectId, row.projectId)));
        ticketId = ticket?.id ?? null;
      }
      const created = await enqueueRun(tx, { ...row, graph }, {
        id: requestId, requestedBy, input: inputText, values: valueMap, ticketId, inputNodeId: resolvedInputNodeId,
      });
      if (!created) {
        const prior = await priorRequest();
        if (!prior) throw new AuthError(409, "Run request ID is already in use.");
        return prior;
      }
      return created;
    });
    return reply.code(202).send(run);
  });
  app.get(`${detail}/runs`, { preHandler: [requirePermission("project:read"), requirePermission("run:read")] }, async req => {
    const [row] = await db.select(summary).from(pipelines).where(await scope(req.params));
    if (!row) throw new AuthError(404, "Pipeline not found.");
    const runs = await db.select(runFields).from(pipelineRuns).where(eq(pipelineRuns.pipelineId, row.id)).orderBy(desc(pipelineRuns.number)).limit(10);
    return runs.map(run => ({ ...run, usage: runTokenUsage(run.results) }));
  });
  app.get(`${detail}/runs/:runId`, { preHandler: [requirePermission("project:read"), requirePermission("run:read")] }, async req => {
    const { runId } = z.object({ runId: z.uuid() }).parse(req.params);
    const [row] = await db.select(summary).from(pipelines).where(await scope(req.params));
    if (!row) throw new AuthError(404, "Pipeline not found.");
    const [run] = await db.select({
      ...runFields, graph: pipelineRuns.graph, runnerLog: pipelineRuns.runnerLog,
      startedById: users.id, startedByName: users.name, startedByEmail: users.email,
    }).from(pipelineRuns).leftJoin(users, eq(pipelineRuns.requestedBy, users.id))
      .where(and(eq(pipelineRuns.pipelineId, row.id), eq(pipelineRuns.id, runId)));
    if (!run) throw new AuthError(404, "Run not found.");
    const artifacts = await db.select({
      id: runArtifacts.id, runId: runArtifacts.runId, kind: runArtifacts.kind, name: runArtifacts.name,
      contentType: runArtifacts.contentType, size: runArtifacts.size, checksum: runArtifacts.checksum,
      createdAt: runArtifacts.createdAt,
    }).from(runArtifacts).where(eq(runArtifacts.runId, runId)).orderBy(asc(runArtifacts.createdAt), asc(runArtifacts.id));
    const metrics = await db.select({
      sampleId: runMetricSamples.id, at: runMetricSamples.at,
      memoryUsedBytes: runMetricSamples.memoryUsedBytes, memoryLimitBytes: runMetricSamples.memoryLimitBytes,
      workspaceBytes: runMetricSamples.workspaceBytes,
      diskAvailableBytes: runMetricSamples.diskAvailableBytes, diskTotalBytes: runMetricSamples.diskTotalBytes,
    }).from(runMetricSamples).where(eq(runMetricSamples.runId, runId))
      .orderBy(asc(runMetricSamples.at), asc(runMetricSamples.id)).limit(5_000);
    const related = { id: pipelineRuns.id, number: pipelineRuns.number, pipelineId: pipelines.id, name: pipelines.name, status: pipelineRuns.status };
    const relations = () => db.select(related).from(pipelineRuns).innerJoin(pipelines, eq(pipelines.id, pipelineRuns.pipelineId));
    const children = await relations().where(eq(pipelineRuns.parentRunId, runId)).orderBy(asc(pipelineRuns.createdAt));
    const [parent] = await relations().where(eq(pipelineRuns.id,
      sql`(select parent_run_id from pipeline_runs where id = ${runId})`));
    const { runnerLog, startedById, startedByName, startedByEmail, ...rest } = run;
    return {
      ...rest,
      usage: runTokenUsage(run.results),
      children, parentRun: parent ?? null,
      startedBy: startedById === null ? null : { id: startedById, name: startedByName ?? "", email: startedByEmail ?? "" },
      graph: migrateGraph(ticketSnapshotGraph(run.graph, run.values, run.sourceEvent)),
      log: runnerLog,
      artifacts,
      metrics: metrics.map(metric => ({ ...metric, at: new Date(metric.at).toISOString() })),
    } satisfies PipelineRunDetail;
  });
  const requestsPath = `${detail}/runs/:runId/model-requests`;
  const readRun = { preHandler: [requirePermission("project:read"), requirePermission("run:read")] };
  async function scopedRun(params: unknown) {
    const { runId } = z.object({ runId: z.uuid() }).parse(params);
    const [run] = await db.select({ id: pipelineRuns.id }).from(pipelineRuns)
      .innerJoin(pipelines, eq(pipelines.id, pipelineRuns.pipelineId))
      .where(and(await scope(params), eq(pipelineRuns.id, runId)));
    if (!run) throw new AuthError(404, "Run not found.");
    return run.id;
  }
  app.get(requestsPath, readRun, async (req, reply) => {
    const runId = await scopedRun(req.params);
    const { nodeId } = z.object({ nodeId: z.string().min(1).max(80) }).parse(req.query);
    const t = modelHttpRequests;
    reply.header("Cache-Control", "private, no-store");
    return db.select({
      id: t.id, method: t.method, url: t.url, headers: t.headers, bodyBytes: t.bodyBytes,
      startedAt: t.startedAt, status: t.status, durationMs: t.durationMs, error: t.error,
      responseHeaders: t.responseHeaders, responseBytes: t.responseBytes,
    }).from(t).where(and(eq(t.runId, runId), eq(t.nodeId, nodeId))).orderBy(asc(t.startedAt), asc(t.id));
  });
  app.get(`${requestsPath}/:requestId`, readRun, async (req, reply) => {
    const runId = await scopedRun(req.params);
    const { requestId } = z.object({ requestId: z.uuid() }).parse(req.params);
    const [request] = await db.select({
      chunks: modelHttpRequests.chunks, responseChunks: modelHttpRequests.responseChunks,
    }).from(modelHttpRequests)
      .where(and(eq(modelHttpRequests.runId, runId), eq(modelHttpRequests.id, requestId)));
    if (!request) throw new AuthError(404, "Model request not found.");
    const keys = [...new Set([...request.chunks, ...(request.responseChunks ?? [])])];
    const chunks = keys.length === 0 ? [] : await db.select().from(modelHttpChunks)
      .where(and(eq(modelHttpChunks.runId, runId), inArray(modelHttpChunks.digest, keys)));
    const content = new Map(chunks.map(row => [row.digest, row.content]));
    const join = (digests: readonly string[]) => digests.map(key => content.get(key) ?? "").join("");
    if (request.chunks.some(key => !content.has(key))) throw new AuthError(404, "Request body unavailable.");
    reply.header("Cache-Control", "private, no-store");
    return {
      body: join(request.chunks),
      responseBody: request.responseChunks === null
        ? null
        : request.responseChunks.every(key => content.has(key)) ? join(request.responseChunks)
          : null,
    };
  });
  app.post(`${detail}/runs/:runId/cancel`, { preHandler: [requirePermission("project:read"), requirePermission("run:cancel")] }, async req => {
    const { runId } = z.object({ runId: z.uuid() }).parse(req.params);
    const where = await scope(req.params);
    return db.transaction(async tx => {
      const [row] = await tx.select({ id: pipelines.id, projectId: pipelines.projectId, runRetention: pipelines.runRetention })
        .from(pipelines).where(where).limit(1);
      if (!row) throw new AuthError(404, "Pipeline not found.");
      const [run] = await tx.select().from(pipelineRuns)
        .where(and(eq(pipelineRuns.pipelineId, row.id), eq(pipelineRuns.id, runId))).for("update");
      if (!run) throw new AuthError(404, "Run not found.");
      if (run.status === "queued") {
        const now = new Date().toISOString();
        await tx.update(pipelineRuns).set({
          status: "cancelled", error: "Run cancelled before it started.", finishedAt: now,
          currentNode: null, heartbeatAt: null, leaseExpiresAt: null, cancelRequestedAt: null,
        }).where(eq(pipelineRuns.id, run.id));
        await emit(tx, {
          entityType: "project", entityId: row.projectId, type: "pipeline.run_finished",
          payload: { pipelineId: row.id, runId: run.id, status: "cancelled" },
        });
        await prunePipelineRuns(tx, row);
        return { status: "cancelled" as const, cancelRequested: false };
      }
      if (run.status === "running") {
        if (run.cancelRequestedAt === null) {
          await tx.update(pipelineRuns).set({ cancelRequestedAt: new Date().toISOString() }).where(eq(pipelineRuns.id, run.id));
        }
        return { status: run.status, cancelRequested: true };
      }
      return { status: run.status, cancelRequested: false };
    });
  });

}
