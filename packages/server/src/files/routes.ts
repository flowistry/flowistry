import { and, eq, ilike, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z, type ProjectFile } from "@flowistry/core";
import { authOf, requirePermission } from "../auth/middleware.js";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import {
  boards, files, memoryEntries, organizations, pipelineFolders, pipelineRuns, pipelines, products, projects,
  promptTemplates, ticketActions, ticketApprovals, ticketArtifacts, ticketComments, ticketFieldSettings, tickets,
} from "../db/schema/index.js";
import { resolveOrganization, resolveProject } from "../orgs/service.js";

const base = "/api/orgs/:org/projects/:project/files";

/** Uploads travel as base64 JSON, so this is also what Fastify's body limit must allow. */
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

const uploadSchema = z.object({
  name: z.string().min(1).max(200),
  contentType: z.string().min(1).max(100),
  data: z.string().min(1).max(Math.ceil(MAX_FILE_BYTES / 3) * 4 + 8),
});

/** True when the file UUID still appears in any saved project content. */
async function fileIsReferenced(db: Db, projectId: string, fileId: string): Promise<boolean> {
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

export function registerFileRoutes(app: FastifyInstance, db: Db) {
  const slugs = (params: unknown) => z.object({ org: z.string(), project: z.string() }).parse(params);
  const projectId = async (params: unknown) => {
    const { org, project } = slugs(params);
    const owner = await resolveOrganization(db, org);
    return (await resolveProject(db, owner.id, project)).id;
  };

  app.post(base, { preHandler: requirePermission("project:write") }, async (req, reply) => {
    const { name, contentType, data } = uploadSchema.parse(req.body);
    if (!IMAGE_TYPES.has(contentType)) throw new AuthError(400, `Unsupported image type: ${contentType}.`);
    const bytes = Buffer.from(data, "base64");
    if (bytes.byteLength === 0) throw new AuthError(400, "That file is empty.");
    if (bytes.byteLength > MAX_FILE_BYTES) throw new AuthError(413, "Images are limited to 8 MiB.");
    const { org, project } = slugs(req.params);
    const [row] = await db.insert(files).values({
      projectId: await projectId(req.params), uploadedBy: authOf(req).user.id, name, contentType,
      data, size: bytes.byteLength,
    }).returning({ id: files.id });
    const file: ProjectFile = {
      id: row!.id, name, contentType, size: bytes.byteLength,
      url: `/api/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/files/${row!.id}`,
    };
    return reply.code(201).send(file);
  });

  app.get(`${base}/:id`, { preHandler: requirePermission("project:read") }, async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const [row] = await db.select({ data: files.data, contentType: files.contentType, name: files.name })
      .from(files).where(and(eq(files.id, id), eq(files.projectId, await projectId(req.params))));
    if (!row) throw new AuthError(404, "File not found.");
    // Clipboard filenames can be localized. Keep the header ASCII and carry the UTF-8 name in filename*.
    const name = row.name.replace(/[\x00-\x1f\x7f/\\]/g, "_");
    const fallback = name.replace(/[^a-zA-Z0-9._ -]/g, "_");
    const encoded = encodeURIComponent(name).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16)}`);
    return reply.type(row.contentType)
      .header("content-disposition", `inline; filename="${fallback}"; filename*=UTF-8''${encoded}`)
      .header("cache-control", "private, max-age=31536000, immutable")
      .send(Buffer.from(row.data, "base64"));
  });

  // Removed Markdown images are deleted only when no other saved content still references them.
  app.delete(`${base}/:id`, { preHandler: requirePermission("project:write") }, async req => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const ownerId = await projectId(req.params);
    const [row] = await db.select({ id: files.id }).from(files)
      .where(and(eq(files.id, id), eq(files.projectId, ownerId))).limit(1);
    if (!row) return { status: "ok" as const, deleted: false };
    if (await fileIsReferenced(db, ownerId, id)) return { status: "ok" as const, deleted: false };
    await db.delete(files).where(and(eq(files.id, id), eq(files.projectId, ownerId)));
    return { status: "ok" as const, deleted: true };
  });
}
