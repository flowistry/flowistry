import { desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { pipelineRuns } from "../db/schema/index.js";
import { cleanupUnreferencedFiles, fileIdsIn } from "../files/references.js";

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Trims older finished runs past the pipeline's retention count and removes project images that
 * were used only by those runs. Active runs are never deleted; 0 keeps every run.
 */
export async function prunePipelineRuns(tx: Transaction, pipeline: {
  id: string; projectId: string; runRetention: number;
}): Promise<number> {
  const keep = pipeline.runRetention;
  if (!Number.isInteger(keep) || keep <= 0) return 0;
  const rows = await tx.select({
    id: pipelineRuns.id, status: pipelineRuns.status, input: pipelineRuns.input, values: pipelineRuns.values,
  }).from(pipelineRuns).where(eq(pipelineRuns.pipelineId, pipeline.id))
    .orderBy(desc(pipelineRuns.number)).offset(keep);
  const stale = rows.filter(run => run.status !== "queued" && run.status !== "running");
  if (stale.length === 0) return 0;
  const candidates = fileIdsIn(...stale.flatMap(run => [run.input, run.values === null ? "" : JSON.stringify(run.values)]));
  await tx.delete(pipelineRuns).where(inArray(pipelineRuns.id, stale.map(run => run.id)));
  await cleanupUnreferencedFiles(tx, pipeline.projectId, candidates);
  return stale.length;
}
