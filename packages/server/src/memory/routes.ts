import { and, asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  createMemoryEntrySchema, DEFAULT_TTL_DAYS, defaultMemoryEntries, editMemoryEntrySchema, MEMORY_KIND_SECTIONS,
  z, type MemoryEntry,
} from "@flowistry/core";
import { authOf, requirePermission } from "../auth/middleware.js";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { isUniqueViolation } from "../db/errors.js";
import { memoryEntries } from "../db/schema/index.js";
import { resolveOrganization, resolveProject } from "../orgs/service.js";

const base = "/api/orgs/:org/projects/:project/memory";
const detail = `${base}/:entryId`;

/** Exactly what a memory entry is to its readers — the owning project stays in the database. */
const fields = {
  id: memoryEntries.id, kind: memoryEntries.kind, key: memoryEntries.key, title: memoryEntries.title,
  summary: memoryEntries.summary, value: memoryEntries.value, sections: memoryEntries.sections,
  sourceType: memoryEntries.sourceType, status: memoryEntries.status, verifiedAt: memoryEntries.verifiedAt,
  ttlDays: memoryEntries.ttlDays, updatedAt: memoryEntries.updatedAt,
};

/**
 * Project memory. The page kinds and their sections live in core, so the editor and any pipeline
 * that reads an entry agree on its shape. A project that has never opened Memory is seeded with the
 * factory's starter facts and pages the first time it is listed.
 */
export function registerMemoryRoutes(app: FastifyInstance, db: Db) {
  const projectIdOf = async (params: unknown) => {
    const { org, project } = z.object({ org: z.string(), project: z.string() }).parse(params);
    const owner = await resolveOrganization(db, org);
    return (await resolveProject(db, owner.id, project)).id;
  };
  const oneOf = async (params: unknown) => {
    const { entryId } = z.object({ entryId: z.uuid() }).parse(params);
    return and(eq(memoryEntries.projectId, await projectIdOf(params)), eq(memoryEntries.id, entryId));
  };
  const read = { preHandler: requirePermission("project:read") };
  const write = { preHandler: requirePermission("project:write") };

  /** Gives a project its starting scaffold once; later deletions are respected. */
  async function seed(projectId: string, userId: string | undefined) {
    const existing = await db.select({ id: memoryEntries.id }).from(memoryEntries)
      .where(eq(memoryEntries.projectId, projectId)).limit(1);
    if (existing.length > 0) return;
    await db.insert(memoryEntries).values(defaultMemoryEntries().map(entry => ({
      projectId, kind: entry.kind, key: entry.key, title: entry.title, summary: entry.summary,
      // The editor renders one field per declared section, so they start present and empty.
      sections: Object.fromEntries(MEMORY_KIND_SECTIONS[entry.kind].map(section => [section, ""])),
      ttlDays: entry.ttlDays, updatedBy: userId ?? null,
    }))).onConflictDoNothing();
  }

  app.get(base, read, async req => {
    const projectId = await projectIdOf(req.params);
    await seed(projectId, authOf(req).user.id);
    const rows = await db.select(fields).from(memoryEntries)
      .where(eq(memoryEntries.projectId, projectId))
      .orderBy(asc(memoryEntries.kind), asc(memoryEntries.key));
    // Timestamps come back as `Date` objects; clients read ISO strings.
    return rows.map(row => ({ ...row, verifiedAt: new Date(row.verifiedAt).toISOString(), updatedAt: new Date(row.updatedAt).toISOString() })) satisfies MemoryEntry[];
  });

  app.post(base, write, async req => {
    const input = createMemoryEntrySchema.parse(req.body);
    const projectId = await projectIdOf(req.params);
    try {
      const [row] = await db.insert(memoryEntries).values({
        projectId, kind: input.kind, key: input.key, title: input.title,
        summary: input.summary ?? "", value: input.value ?? null, sections: input.sections ?? {},
        ttlDays: input.ttlDays ?? DEFAULT_TTL_DAYS[input.kind], updatedBy: authOf(req).user.id,
      }).returning(fields);
      if (row === undefined) throw new AuthError(500, "Could not save the memory entry.");
      return { ...row, verifiedAt: new Date(row.verifiedAt).toISOString(), updatedAt: new Date(row.updatedAt).toISOString() } satisfies MemoryEntry;
    } catch (err) {
      if (isUniqueViolation(err)) throw new AuthError(409, "That memory key is already used.");
      throw err;
    }
  });

  app.patch(detail, write, async req => {
    const input = editMemoryEntrySchema.parse(req.body);
    const where = await oneOf(req.params);
    const patch: Record<string, unknown> = { updatedAt: new Date(), updatedBy: authOf(req).user.id };
    if (input.title !== undefined) patch.title = input.title;
    if (input.summary !== undefined) patch.summary = input.summary;
    if (input.value !== undefined) patch.value = input.value;
    if (input.sections !== undefined) patch.sections = input.sections;
    if (input.ttlDays !== undefined) patch.ttlDays = input.ttlDays;
    if (input.status !== undefined) patch.status = input.status;
    // “Still true” (or an explicit edit) resets the freshness clock.
    if (input.verify === true) patch.verifiedAt = new Date();
    const [row] = await db.update(memoryEntries).set(patch).where(where).returning(fields);
    if (row === undefined) throw new AuthError(404, "Memory entry not found.");
    return { ...row, verifiedAt: new Date(row.verifiedAt).toISOString(), updatedAt: new Date(row.updatedAt).toISOString() } satisfies MemoryEntry;
  });

  app.delete(detail, write, async req => {
    const where = await oneOf(req.params);
    const [row] = await db.delete(memoryEntries).where(where).returning({ id: memoryEntries.id });
    if (row === undefined) throw new AuthError(404, "Memory entry not found.");
    return { status: "ok" };
  });
}
