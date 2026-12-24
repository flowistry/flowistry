import { and, asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { createPromptTemplateSchema, editPromptTemplateSchema, z, type PromptTemplate } from "@flowistry/core";
import { requirePermission } from "../auth/middleware.js";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { isUniqueViolation } from "../db/errors.js";
import { promptTemplates } from "../db/schema/index.js";
import { resolveOrganization, resolveProject } from "../orgs/service.js";

const base = "/api/orgs/:org/projects/:project/templates";
const detail = `${base}/:templateId`;
/** Exactly what a template is to its readers — the owning project stays in the database. */
const fields = { id: promptTemplates.id, name: promptTemplates.name, text: promptTemplates.text, createdAt: promptTemplates.createdAt };

/**
 * The project's template library: reusable `{{ … }}` text a node popup inserts into a field.
 * Scoped to the project like the board vocabulary, because a prompt is written in that project's
 * terms. Inserting copies the text into the node, so editing the library never rewrites a flow
 * that already used it — a saved run keeps rendering what it rendered then.
 */
export function registerTemplateRoutes(app: FastifyInstance, db: Db) {
  const projectIdOf = async (params: unknown) => {
    const { org, project } = z.object({ org: z.string(), project: z.string() }).parse(params);
    const owner = await resolveOrganization(db, org);
    return (await resolveProject(db, owner.id, project)).id;
  };
  const oneOf = async (params: unknown) => {
    const { templateId } = z.object({ templateId: z.uuid() }).parse(params);
    return and(eq(promptTemplates.projectId, await projectIdOf(params)), eq(promptTemplates.id, templateId));
  };
  const read = { preHandler: requirePermission("project:read") };
  const write = { preHandler: requirePermission("project:write") };

  app.get(base, read, async req => {
    const projectId = await projectIdOf(req.params);
    return db.select(fields).from(promptTemplates).where(eq(promptTemplates.projectId, projectId))
      .orderBy(asc(promptTemplates.name), asc(promptTemplates.id));
  });

  app.post(base, write, async req => {
    const input = createPromptTemplateSchema.parse(req.body);
    const projectId = await projectIdOf(req.params);
    try {
      const [row] = await db.insert(promptTemplates).values({ projectId, ...input }).returning(fields);
      if (row === undefined) throw new AuthError(500, "Could not save the template.");
      return row satisfies PromptTemplate;
    } catch (err) {
      if (isUniqueViolation(err)) throw new AuthError(409, "A template with that name already exists.");
      throw err;
    }
  });

  app.patch(detail, write, async req => {
    const input = editPromptTemplateSchema.parse(req.body);
    const where = await oneOf(req.params);
    try {
      const [row] = await db.update(promptTemplates).set(input).where(where).returning(fields);
      if (!row) throw new AuthError(404, "Template not found.");
      return row satisfies PromptTemplate;
    } catch (err) {
      if (isUniqueViolation(err)) throw new AuthError(409, "A template with that name already exists.");
      throw err;
    }
  });

  app.delete(detail, write, async req => {
    const where = await oneOf(req.params);
    const [row] = await db.delete(promptTemplates).where(where).returning({ id: promptTemplates.id });
    if (!row) throw new AuthError(404, "Template not found.");
    return { status: "ok" as const };
  });
}
