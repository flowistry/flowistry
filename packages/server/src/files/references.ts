import { and, eq, ilike, inArray, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import {
  boards, files, memoryEntries, organizations, pipelineFolders, pipelineRuns, pipelines, products, projects,
  promptTemplates, ticketActions, ticketApprovals, ticketArtifacts, ticketComments, ticketFieldSettings, tickets,
} from "../db/schema/index.js";

type Reader = Pick<Db, "select">;
type Store = Pick<Db, "select" | "delete">;

const FILE_ID = /\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

/** Project-image file ids mentioned in saved text, deduplicated. */
export function fileIdsIn(...texts: readonly (string | null | undefined)[]): string[] {
  const ids = new Set<string>();
  for (const text of texts) {
    if (text === null || text === undefined || text === "") continue;
    for (const match of text.matchAll(FILE_ID)) ids.add(match[1]!.toLowerCase());
  }
  return [...ids];
}

/** True when the file UUID still appears in any saved project content. */
export async function fileIsReferenced(db: Reader, projectId: string, fileId: string): Promise<boolean> {
  const pattern = `%${fileId}%`;
  const checks = await Promise.all([
    db.select({ id: tickets.id }).from(tickets).where(and(eq(tickets.projectId, projectId),
      or(ilike(tickets.description, pattern), sql`${tickets.fields}::text ILIKE ${pattern}`))).limit(1),
    db.select({ id: ticketComments.id }).from(ticketComments).where(and(eq(ticketComments.projectId, projectId),
      ilike(ticketComments.body, pattern))).limit(1),
    db.select({ id: ticketApprovals.id }).from(ticketApprovals).innerJoin(tickets, eq(tickets.id, ticketApprovals.ticketId))
      .where(and(eq(tickets.projectId, projectId),
        or(ilike(ticketApprovals.description, pattern), sql`${ticketApprovals.items}::text ILIKE ${pattern}`))).limit(1),
    db.select({ id: ticketArtifacts.id }).from(ticketArtifacts).innerJoin(tickets, eq(tickets.id, ticketArtifacts.ticketId))
      .where(and(eq(tickets.projectId, projectId),
        or(ilike(ticketArtifacts.description, pattern), sql`${ticketArtifacts.metadata}::text ILIKE ${pattern}`))).limit(1),
    db.select({ id: ticketFieldSettings.projectId }).from(ticketFieldSettings).where(and(
      eq(ticketFieldSettings.projectId, projectId), sql`${ticketFieldSettings.settings}::text ILIKE ${pattern}`)).limit(1),
    db.select({ id: boards.id }).from(boards).where(and(eq(boards.projectId, projectId),
      ilike(boards.description, pattern))).limit(1),
    db.select({ id: pipelines.id }).from(pipelines).where(and(eq(pipelines.projectId, projectId),
      sql`${pipelines.graph}::text ILIKE ${pattern}`)).limit(1),
    db.select({ id: pipelineRuns.id }).from(pipelineRuns).innerJoin(pipelines, eq(pipelines.id, pipelineRuns.pipelineId))
      .where(and(eq(pipelines.projectId, projectId), or(ilike(pipelineRuns.input, pattern),
        sql`${pipelineRuns.values}::text ILIKE ${pattern}`))).limit(1),
    db.select({ id: pipelineFolders.id }).from(pipelineFolders).where(and(eq(pipelineFolders.projectId, projectId),
      ilike(pipelineFolders.description, pattern))).limit(1),
    db.select({ id: promptTemplates.id }).from(promptTemplates).where(and(eq(promptTemplates.projectId, projectId),
      ilike(promptTemplates.text, pattern))).limit(1),
    db.select({ id: memoryEntries.id }).from(memoryEntries).where(and(eq(memoryEntries.projectId, projectId),
      or(ilike(memoryEntries.summary, pattern), ilike(memoryEntries.value, pattern),
        sql`${memoryEntries.sections}::text ILIKE ${pattern}`))).limit(1),
    db.select({ id: ticketActions.id }).from(ticketActions).innerJoin(pipelines, eq(pipelines.id, ticketActions.pipelineId))
      .where(and(eq(pipelines.projectId, projectId), sql`${ticketActions.config}::text ILIKE ${pattern}`)).limit(1),
  ]);
  if (checks.some(rows => rows.length > 0)) return true;
  const [context] = await db.select({
    project: projects.description, product: products.description, org: organizations.description,
  }).from(projects)
    .innerJoin(products, eq(products.id, projects.productId))
    .innerJoin(organizations, eq(organizations.id, projects.orgId))
    .where(eq(projects.id, projectId)).limit(1);
  return [context?.project, context?.product, context?.org].some(value => value?.includes(fileId) === true);
}

/** Deletes candidate image rows that no saved project content references anymore. */
export async function cleanupUnreferencedFiles(db: Store, projectId: string, candidates: readonly string[]): Promise<number> {
  if (candidates.length === 0) return 0;
  const unreferenced: string[] = [];
  for (const id of new Set(candidates.map(candidate => candidate.toLowerCase()))) {
    if (!(await fileIsReferenced(db, projectId, id))) unreferenced.push(id);
  }
  if (unreferenced.length === 0) return 0;
  await db.delete(files).where(and(eq(files.projectId, projectId), inArray(files.id, unreferenced)));
  return unreferenced.length;
}
