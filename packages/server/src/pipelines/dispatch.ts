import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { approvalOnly, grants, requiresEvent, migrateGraph, nodePreventsManualChanges, RUN_QUEUE_CHANNEL, ticketSourceMatches, type TicketTrigger } from "@flowistry/core";
import { AuthError, getAuthContext } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { pipelines, pipelineRuns, projects } from "../db/schema/index.js";
import { emit } from "../events/repository.js";
import { prunePipelineRuns } from "./retention.js";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
type PipelineRow = typeof pipelines.$inferSelect;

/** Both callers hold the pipeline row lock through numbering, snapshot and notification. */
export async function enqueueRun(tx: Transaction, pipeline: PipelineRow, run: {
  id: string; requestedBy: string; input: string; values: Record<string, string> | null; ticketId?: string | null;
  actionId?: string; actionRevision?: string; actionKey?: string; actionLabel?: string; removeActionRevision?: string;
  inputNodeId?: string | null; parentRunId?: string; ancestors?: string[]; preventManualChanges?: boolean;
}, sourceEvent?: TicketTrigger) {
  if (!sourceEvent && approvalOnly(pipeline.graph))
    throw new AuthError(409, "This pipeline starts only from its configured event.");
  const [project] = await tx.select({ agentPoolId: projects.agentPoolId }).from(projects)
    .where(eq(projects.id, pipeline.projectId)).limit(1);
  if (project === undefined || project.agentPoolId === null)
    throw new AuthError(409, "This project has no Agent Pool assigned. Choose one in Project Settings before running pipelines.");
  const [sequence] = await tx.select({ next: sql<number>`coalesce(max(${pipelineRuns.number}), 0) + 1` })
    .from(pipelineRuns).where(eq(pipelineRuns.pipelineId, pipeline.id));
  const [created] = await tx.insert(pipelineRuns).values({
    ...run, sourceEvent, pipelineId: pipeline.id, revision: pipeline.revision, graph: pipeline.graph, number: sequence!.next,
    // Order automatic dispatch after field changes written in the same transaction.
    poolId: project.agentPoolId, createdAt: sql`clock_timestamp()`,
  }).onConflictDoNothing().returning({ id: pipelineRuns.id });
  if (created) {
    await emit(tx, { entityType: "project", entityId: pipeline.projectId, type: "pipeline.run_queued",
      payload: { pipelineId: pipeline.id, runId: run.id, ...(sourceEvent && { trigger: sourceEvent, ticketId: run.values?.ticketId }) } });
    await tx.execute(sql`select pg_notify(${RUN_QUEUE_CHANNEL}, ${run.id})`);
    await prunePipelineRuns(tx, pipeline);
  }
  return created;
}

/** Event and matching runs commit with the ticket. Paused events are never backfilled. */
export async function onTicketEvent(tx: Transaction, event: TicketTrigger, ticket: {
  id: string; projectId: string; boardId: string; title: string; number: number; typeId: string; statusId: string;
  changedKeys?: string; fieldRevision?: number;
  reviewValues?: Record<string, string>;
  approvalKey?: string; approvalValues?: Record<string, string>;
  actionKey?: string; actionOperation?: "add" | "remove";
}, ancestors: string[] = []) {
  // Named sources match by kind in SQL; a general trigger still has to pass its own filters.
  const listens = (kind: string) => sql`${pipelines.graph} @> ${JSON.stringify({ nodes: [{ kind }] })}::jsonb`;
  const listeners = await tx.select().from(pipelines).where(and(eq(pipelines.projectId, ticket.projectId),
    eq(pipelines.state, "enabled"), requiresEvent(event) ? listens(event) : sql`(${listens(event)} or ${listens("ticket.any")})`))
    .orderBy(asc(pipelines.id)).for("update");
  for (const pipeline of listeners) {
    if (ancestors.length >= 12 || ancestors.includes(pipeline.id)) continue;
    const graph = migrateGraph(pipeline.graph);
    const matching = graph.nodes.filter(node => ticketSourceMatches(node, event, ticket));
    if (!matching.length) continue;
    const owner = pipeline.automatedBy;
    if (!owner) continue;
    const ctx = await getAuthContext(tx, owner).catch((err: unknown) => {
      if (err instanceof AuthError && err.status === 401) return null;
      throw err;
    });
    if (ctx?.user.status !== "active" || !grants(ctx.permissions, "task:dispatch") || !grants(ctx.permissions, "project:read")) continue;
    const values = {
      ...ticket.approvalValues, ...ticket.reviewValues,
      ...(ticket.changedKeys && { changedKeys: ticket.changedKeys, fieldRevision: String(ticket.fieldRevision) }),
      ...(ticket.actionKey !== undefined && { actionKey: ticket.actionKey, actionOperation: ticket.actionOperation ?? "" }),
      ticketId: ticket.id, title: ticket.title, ticketNumber: String(ticket.number),
      boardId: ticket.boardId, typeId: ticket.typeId, statusId: ticket.statusId,
    };
    const created = await enqueueRun(tx, { ...pipeline, graph }, {
      id: randomUUID(), requestedBy: owner, input: ticket.title, values, ticketId: ticket.id, ancestors,
      // One run executes every matching branch; unrelated triggers cannot lock the ticket.
      preventManualChanges: matching.some(nodePreventsManualChanges),
    }, event);
    if (!created) throw new Error("Automatic run ID conflict.");
  }
}
