import { and, eq, type SQL } from "drizzle-orm";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { pipelineRuns, pipelines } from "../db/schema/index.js";
import { emit } from "../events/repository.js";
import { cleanupUnreferencedFiles, fileIdsIn } from "../files/references.js";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export async function removePipeline(tx: Tx, where: SQL | undefined, revision: number) {
  if (!where) throw new AuthError(400, "Pipeline scope is required.");
  const [existing] = await tx.select({ id: pipelines.id, graph: pipelines.graph }).from(pipelines).where(where).limit(1).for("update");
  if (!existing) throw new AuthError(409, "Pipeline changed or was removed. Reload before deleting.");
  const runs = await tx.select({ input: pipelineRuns.input, values: pipelineRuns.values }).from(pipelineRuns)
    .where(eq(pipelineRuns.pipelineId, existing.id));
  const [row] = await tx.delete(pipelines).where(and(where, eq(pipelines.revision, revision))).returning();
  if (!row) throw new AuthError(409, "Pipeline changed or was removed. Reload before deleting.");
  const candidates = fileIdsIn(JSON.stringify(existing.graph),
    ...runs.flatMap(run => [run.input, run.values === null ? "" : JSON.stringify(run.values)]));
  await cleanupUnreferencedFiles(tx, row.projectId, candidates);
  await emit(tx, { entityType: "project", entityId: row.projectId, type: "pipeline.deleted", payload: { pipelineId: row.id } });
}
