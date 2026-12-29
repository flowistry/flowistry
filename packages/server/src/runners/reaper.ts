import { finishReviewChecks } from "../reviews/service.js";
import { and, eq, lt, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { events, pipelineRuns, pipelines } from "../db/schema/index.js";
import { markManagerOffline } from "../agents/service.js";

const INTERRUPTED = "Interrupted — the worker stopped before this run finished.";
const REAPER_INTERVAL_MS = 5_000;

/** Marks runs whose runner stopped renewing its lease as interrupted; keeps whatever trace arrived. */
export async function reapExpiredLeases(db: Db): Promise<number> {
  const now = new Date().toISOString();
  const finished = await db.transaction(async tx => {
    const rows = await tx.update(pipelineRuns).set({
      status: "interrupted",
      error: INTERRUPTED,
      finishedAt: now,
      heartbeatAt: null,
      leaseExpiresAt: null,
    }).where(and(
      eq(pipelineRuns.status, "running"),
      or(
        lt(pipelineRuns.leaseExpiresAt, now),
        sql`${pipelineRuns.leaseExpiresAt} is null`,
      ),
    )).returning({ id: pipelineRuns.id, pipelineId: pipelineRuns.pipelineId, status: pipelineRuns.status,
      sourceEvent: pipelineRuns.sourceEvent, values: pipelineRuns.values, ticketId: pipelineRuns.ticketId, graph: pipelineRuns.graph });
    for (const run of rows) await finishReviewChecks(tx, run, "interrupted");
    if (rows.length === 0) return rows;
    const pipelineIds = [...new Set(rows.map(row => row.pipelineId))];
    const projectRows = await tx.select({ id: pipelines.id, projectId: pipelines.projectId }).from(pipelines)
      .where(sql`${pipelines.id} in (${sql.join(pipelineIds.map(id => sql`${id}`), sql`, `)})`);
    const projectByPipeline = new Map(projectRows.map(row => [row.id, row.projectId]));
    await tx.insert(events).values(rows.map(row => ({
      entityType: "project",
      entityId: projectByPipeline.get(row.pipelineId) ?? row.pipelineId,
      type: "pipeline.run_finished",
      payload: { pipelineId: row.pipelineId, runId: row.id, status: row.status },
    })));
    return rows;
  });
  return finished.length;
}

export function startRunnerReaper(db: Db, log?: { warn: (msg: string) => void; info?: (msg: string) => void }): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  async function sweep(): Promise<void> {
    try {
      const interrupted = await reapExpiredLeases(db);
      if (interrupted > 0) log?.info?.(`Interrupted ${interrupted} expired runner run(s).`);
      await markManagerOffline(db);
    } catch (err) {
      log?.warn(`Runner reaper failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!stopped) timer = setTimeout(() => void sweep(), REAPER_INTERVAL_MS);
  }
  void sweep();
  return () => { stopped = true; if (timer !== undefined) clearTimeout(timer); };
}
