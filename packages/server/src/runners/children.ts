import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, or } from "drizzle-orm";
import { executionOrder, grants, migrateGraph, normalizeRunValues, resolveInputNodeRef, runEntry, triggerFields, z, type ChildRun, type GraphNode } from "@flowistry/core";
import { AuthError, getAuthContext } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { pipelineRuns, pipelines, tickets } from "../db/schema/index.js";
import { enqueueRun } from "../pipelines/dispatch.js";

type Run = typeof pipelineRuns.$inferSelect;

export async function startChildren(db: Db, parent: Run, projectId: string, body: unknown) {
  const { targets, values, wait, inputNodeId, allowDisabled = false } = z.object({
    targets: z.array(z.string().trim().min(1).max(200)).min(1).max(12),
    values: z.record(z.string(), z.string().max(100_000)), wait: z.boolean(),
    inputNodeId: z.string().trim().min(1).max(200).optional(),
    allowDisabled: z.boolean().optional(),
  }).parse(body);
  const actor = await getAuthContext(db, parent.requestedBy);
  if (actor.user.status !== "active" || !grants(actor.permissions, "task:dispatch") || !grants(actor.permissions, "project:read"))
    throw new AuthError(403, "Pipeline dispatch is not permitted.");
  const ancestors = [...parent.ancestors, parent.pipelineId];
  if (ancestors.length > 12) throw new AuthError(409, "Maximum pipeline call depth reached.");
  return db.transaction(async tx => {
    const rows = await tx.select().from(pipelines).where(and(eq(pipelines.projectId, projectId),
      or(inArray(pipelines.id, targets.filter(t => z.uuid().safeParse(t).success)), inArray(pipelines.name, targets))))
      .orderBy(asc(pipelines.id)).for("update");
    const ids: string[] = [];
    for (const target of targets) {
      const matches = rows.filter(row => row.id === target || row.name === target);
      const row = matches[0];
      if (!row || matches.length !== 1) throw new AuthError(400, `Choose a unique project pipeline for “${target}”.`);
      if (!allowDisabled && row.state !== "enabled") throw new AuthError(409, `Pipeline “${row.name}” is disabled.`);
      if (ancestors.includes(row.id)) throw new AuthError(409, `Recursive call to “${row.name}” blocked.`);
      const graph = migrateGraph(row.graph);
      let selectedInput: GraphNode | undefined;
      if (inputNodeId !== undefined) {
        try { selectedInput = resolveInputNodeRef(graph, inputNodeId); }
        catch (e) { throw new AuthError(400, `${row.name}: ${e instanceof Error ? e.message : "Invalid input node"}`); }
      }
      const fields = triggerFields(selectedInput ?? runEntry(graph));
      let normalized: Record<string, string> | null = null;
      try {
        executionOrder(graph, true);
        if (fields.length) normalized = normalizeRunValues(fields, values);
        else if (Object.keys(values).some(k => k !== "text")) throw new Error("This pipeline takes only a text input.");
      } catch (e) { throw new AuthError(400, `${row.name}: ${e instanceof Error ? e.message : "Invalid inputs"}`); }
      const named = normalized?.ticketId;
      let ticketId = parent.ticketId;
      if (named) {
        const [found] = await tx.select({ id: tickets.id }).from(tickets).where(and(eq(tickets.projectId, projectId),
          z.uuid().safeParse(named).success ? eq(tickets.id, named) : eq(tickets.number, /^#?\d{1,9}$/.test(named) ? Number(named.replace("#", "")) : -1)));
        if (!found) throw new AuthError(400, "Child input ticketId does not name a ticket in this project.");
        ticketId = found.id;
      }
      const id = randomUUID();
      await enqueueRun(tx, { ...row, graph }, { id, parentRunId: parent.id, ancestors, ticketId,
        inputNodeId: selectedInput?.id ?? null,
        requestedBy: parent.requestedBy, values: normalized,
        input: (normalized ? normalized[fields[0]!.name] ?? "" : values.text ?? "").slice(0, 4000) });
      ids.push(id);
    }
    return ids;
  });
}

export async function childResults(db: Db, parentId: string, ids: string[]): Promise<ChildRun[]> {
  const rows = await db.select({ id: pipelineRuns.id, number: pipelineRuns.number, pipelineId: pipelineRuns.pipelineId,
    status: pipelineRuns.status, error: pipelineRuns.error, results: pipelineRuns.results }).from(pipelineRuns)
    .where(and(eq(pipelineRuns.parentRunId, parentId), inArray(pipelineRuns.id, ids)));
  return ids.map(id => {
    const row = rows.find(r => r.id === id);
    if (!row) throw new AuthError(404, "Child run not found.");
    const { results, ...run } = row;
    const step = results.find(r => r.kind === "pipeline.output" && r.outputs.json !== undefined)
      ?? results.find(r => r.kind === "sink" && Object.keys(r.outputs).length);
    let output: unknown = step?.outputs.text ?? null;
    if (step?.outputs.json) {
      try { output = JSON.parse(step.outputs.json); } catch { output = step.outputs.json; }
    }
    return { ...run, output: run.status === "succeeded" ? output : null };
  });
}
