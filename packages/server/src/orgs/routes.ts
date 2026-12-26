import { and, asc, count, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  createOrganizationRequestSchema,
  createProductRequestSchema,
  createProjectRequestSchema,
  updateOrganizationRequestSchema,
  updateProductRequestSchema,
  updateProjectRequestSchema,
  type Organization,
  type OrganizationListResponse,
  type Product,
  type ProductListResponse,
  type Project,
  type ProjectListResponse,
} from "@flowistry/core";
import { isUniqueViolation, type Db } from "../db/client.js";
import { agentPools, boards, organizations, products, projects, repositories, events } from "../db/schema/index.js";
import { emit } from "../events/repository.js";
import { removeRepositoryCache } from "../repositories/cache.js";
import { requirePermission } from "../auth/middleware.js";
import { boardVocabulary } from "../tickets/vocabulary.js";
import { AuthError } from "../auth/service.js";
import {
  resolveOrganization, resolveProduct, resolveProject, resolveProjectInProduct, toOrganization, toProduct, toProject,
} from "./service.js";
/**
 * Organizations, their products and their projects.
 * Routes: /api/orgs, /api/projects,
 * /api/orgs/:org/products(/:product), /api/orgs/:org/products/:product/projects(/:project).
 */
export function registerOrgRoutes(app: FastifyInstance, db: Db, repositoryCacheDir?: string): void {
  // ---------- Organizations ----------

  app.get("/api/orgs", { preHandler: requirePermission("org:read") }, async (): Promise<OrganizationListResponse> => {
    const rows = await db.select().from(organizations).orderBy(asc(organizations.createdAt));
    return { items: rows.map(toOrganization), nextCursor: null };
  });

  app.post("/api/orgs", { preHandler: requirePermission("org:write") }, async (request): Promise<Organization> => {
    const body = createOrganizationRequestSchema.parse(request.body);
    let row;
    try {
      [row] = await db.insert(organizations).values(body).returning();
    } catch (err) {
      if (isUniqueViolation(err)) throw new AuthError(409, "organization slug already taken");
      throw err;
    }
    if (row === undefined) throw new Error("insert returned no row");
    // Every organization starts with one product, so projects always have a home.
    await db.insert(products).values({
      orgId: row.id, slug: "general", name: "General",
      description: "Starter product. Rename it and group projects inside it.",
    }).onConflictDoNothing();
    await emit(db, {
      entityType: "organization",
      entityId: row.id,
      type: "organization.created",
      payload: { slug: row.slug, name: row.name },
    });
    return toOrganization(row);
  });

  app.get("/api/orgs/:org", { preHandler: requirePermission("org:read") }, async (request): Promise<Organization> => {
    const { org } = request.params as { org: string };
    return toOrganization(await resolveOrganization(db, org));
  });

  app.patch(
    "/api/orgs/:org",
    { preHandler: requirePermission("org:write") },
    async (request): Promise<Organization> => {
      const { org } = request.params as { org: string };
      const existing = await resolveOrganization(db, org);
      const body = updateOrganizationRequestSchema.parse(request.body);
      const [row] = await db
        .update(organizations)
        .set({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          updatedAt: new Date(),
        })
        .where(eq(organizations.id, existing.id))
        .returning();
      if (row === undefined) throw new Error("update returned no row");
      await emit(db, {
        entityType: "organization",
        entityId: existing.id,
        type: "organization.updated",
        payload: { ...body },
      });
      return toOrganization(row);
    },
  );

  // Deleting cascades: the org's projects and their event rows go with it.
  app.delete(
    "/api/orgs/:org",
    { preHandler: requirePermission("org:write") },
    async (request): Promise<{ status: "ok" }> => {
      const { org } = request.params as { org: string };
      const existing = await resolveOrganization(db, org);
      const orgProjects = await db.select({ id: projects.id }).from(projects).where(eq(projects.orgId, existing.id));
      const projectIds = orgProjects.map((p) => p.id);
      const repoIds = repositoryCacheDir === undefined ? [] : (await db.select({ id: repositories.id }).from(repositories)
        .where(eq(repositories.orgId, existing.id))).map(row => row.id);
      await db.transaction(async (tx) => {
        if (projectIds.length > 0) {
          await tx.delete(events).where(and(eq(events.entityType, "project"), inArray(events.entityId, projectIds)));
          await tx.delete(projects).where(eq(projects.orgId, existing.id));
        }
        await tx.delete(events).where(and(eq(events.entityType, "organization"), eq(events.entityId, existing.id)));
        await tx.delete(organizations).where(eq(organizations.id, existing.id));
      });
      // Append-only tombstone survives the cascade as the audit trail.
      await emit(db, {
        entityType: "organization",
        entityId: existing.id,
        type: "organization.deleted",
        payload: { slug: existing.slug, projectsDeleted: projectIds.length },
      });
      if (repositoryCacheDir !== undefined) {
        await Promise.all(repoIds.map(id => removeRepositoryCache(repositoryCacheDir, id).catch(() => undefined)));
      }
      return { status: "ok" };
    },
  );

  // ---------- Products ----------
  const listProducts = async (orgId: string): Promise<ProductListResponse> => {
    const rows = await db.select({
      product: products,
      projectCount: count(projects.id),
    }).from(products)
      .leftJoin(projects, eq(projects.productId, products.id))
      .where(eq(products.orgId, orgId))
      .groupBy(products.id)
      .orderBy(asc(products.createdAt));
    return { items: rows.map(row => toProduct(row.product, Number(row.projectCount))), nextCursor: null };
  };

  app.get(
    "/api/orgs/:org/products",
    { preHandler: requirePermission("project:read") },
    async (request): Promise<ProductListResponse> => {
      const { org } = request.params as { org: string };
      return listProducts((await resolveOrganization(db, org)).id);
    },
  );

  app.post(
    "/api/orgs/:org/products",
    { preHandler: requirePermission("project:write") },
    async (request): Promise<Product> => {
      const { org } = request.params as { org: string };
      const orgRow = await resolveOrganization(db, org);
      const body = createProductRequestSchema.parse(request.body);
      let row;
      try {
        [row] = await db.insert(products).values({ ...body, orgId: orgRow.id }).returning();
      } catch (err) {
        if (isUniqueViolation(err)) throw new AuthError(409, "product slug already taken in this organization");
        throw err;
      }
      if (row === undefined) throw new Error("insert returned no row");
      return toProduct(row, 0);
    },
  );

  app.patch(
    "/api/orgs/:org/products/:product",
    { preHandler: requirePermission("project:write") },
    async (request): Promise<Product> => {
      const { org, product } = request.params as { org: string; product: string };
      const orgRow = await resolveOrganization(db, org);
      const existing = await resolveProduct(db, orgRow.id, product);
      const body = updateProductRequestSchema.parse(request.body);
      const [row] = await db.update(products).set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        updatedAt: new Date(),
      }).where(eq(products.id, existing.id)).returning();
      if (row === undefined) throw new Error("update returned no row");
      const [tally] = await db.select({ value: count(projects.id) }).from(projects)
        .where(eq(projects.productId, row.id));
      return toProduct(row, Number(tally?.value ?? 0));
    },
  );

  // A product with projects cannot be deleted: move them first, so nothing disappears by surprise.
  app.delete(
    "/api/orgs/:org/products/:product",
    { preHandler: requirePermission("project:write") },
    async (request): Promise<{ status: "ok" }> => {
      const { org, product } = request.params as { org: string; product: string };
      const orgRow = await resolveOrganization(db, org);
      const existing = await resolveProduct(db, orgRow.id, product);
      const [tally] = await db.select({ value: count(projects.id) }).from(projects)
        .where(eq(projects.productId, existing.id));
      const used = Number(tally?.value ?? 0);
      if (used > 0)
        throw new AuthError(409, `This product still has ${used} project${used === 1 ? "" : "s"}. Move or delete them first.`);
      await db.delete(products).where(eq(products.id, existing.id));
      return { status: "ok" as const };
    },
  );

  // ---------- Projects ----------
  const projectRows = (where?: ReturnType<typeof eq>) => db.select({ project: projects, product: products })
    .from(projects)
    .innerJoin(products, eq(products.id, projects.productId))
    .where(where)
    .orderBy(asc(projects.createdAt));

  const listProjects = async (orgId?: string): Promise<ProjectListResponse> => {
    const rows = await projectRows(orgId === undefined ? undefined : eq(projects.orgId, orgId));
    return { items: rows.map(row => toProject(row.project, row.product)), nextCursor: null };
  };

  app.get("/api/projects", { preHandler: requirePermission("project:read") }, () => listProjects());

  app.get(
    "/api/orgs/:org/projects",
    { preHandler: requirePermission("project:read") },
    async (request): Promise<ProjectListResponse> => {
      const { org } = request.params as { org: string };
      const orgRow = await resolveOrganization(db, org);
      return listProjects(orgRow.id);
    },
  );

  app.get(
    "/api/orgs/:org/products/:product/projects",
    { preHandler: requirePermission("project:read") },
    async (request): Promise<ProjectListResponse> => {
      const { org, product } = request.params as { org: string; product: string };
      const orgRow = await resolveOrganization(db, org);
      const productRow = await resolveProduct(db, orgRow.id, product);
      const rows = await projectRows(eq(projects.productId, productRow.id));
      return { items: rows.map(row => toProject(row.project, row.product)), nextCursor: null };
    },
  );

  app.get(
    "/api/orgs/:org/products/:product/projects/:project",
    { preHandler: requirePermission("project:read") },
    async (request): Promise<Project> => {
      const { org, product, project } = request.params as { org: string; product: string; project: string };
      const orgRow = await resolveOrganization(db, org);
      const found = await resolveProjectInProduct(db, orgRow.id, product, project);
      return toProject(found.row, found.product);
    },
  );

  const createProject = async (request: { params: unknown; body: unknown }): Promise<Project> => {
    const { org, product } = request.params as { org: string; product?: string };
    const orgRow = await resolveOrganization(db, org);
    // Old-style creation names no product; it lands in the org's first one.
    const [fallback] = product === undefined
      ? await db.select().from(products).where(eq(products.orgId, orgRow.id))
        .orderBy(asc(products.createdAt)).limit(1)
      : [undefined];
    const productRow = product === undefined ? fallback : await resolveProduct(db, orgRow.id, product);
    if (productRow === undefined) throw new AuthError(400, "Create a product first, then add projects to it.");
    const body = createProjectRequestSchema.parse(request.body);
    const [defaultPool] = await db.select({ id: agentPools.id }).from(agentPools)
      .orderBy(asc(agentPools.createdAt), asc(agentPools.id)).limit(1);
    let row;
    try {
      [row] = await db.insert(projects).values({
        ...body, orgId: orgRow.id, productId: productRow.id, agentPoolId: defaultPool?.id ?? null,
      }).returning();
    } catch (err) {
      if (isUniqueViolation(err)) throw new AuthError(409, "project slug already taken in this product");
      throw err;
    }
    if (row === undefined) throw new Error("insert returned no row");
    // Every project starts with one default board and its starter vocabulary.
    const [board] = await db.insert(boards).values({ projectId: row.id, name: "Board" }).onConflictDoNothing().returning();
    if (board !== undefined) {
      await boardVocabulary(db, row.id, board.id, "board.columns");
      await boardVocabulary(db, row.id, board.id, "board.types");
    }
    await emit(db, {
      entityType: "project",
      entityId: row.id,
      type: "project.created",
      payload: { slug: row.slug, name: row.name, org: orgRow.slug },
    });
    return toProject(row, productRow);
  };

  app.post(
    "/api/orgs/:org/products/:product/projects",
    { preHandler: requirePermission("project:write") },
    createProject,
  );
  app.post("/api/orgs/:org/projects", { preHandler: requirePermission("project:write") }, createProject);

  app.get(
    "/api/orgs/:org/projects/:project",
    { preHandler: requirePermission("project:read") },
    async (request): Promise<Project> => {
      const { org, project } = request.params as { org: string; project: string };
      const orgRow = await resolveOrganization(db, org);
      const row = await resolveProject(db, orgRow.id, project);
      const productRow = await resolveProduct(db, orgRow.id, row.productId);
      return toProject(row, productRow);
    },
  );

  app.patch(
    "/api/orgs/:org/projects/:project",
    { preHandler: requirePermission("project:write") },
    async (request): Promise<Project> => {
      const { org, project } = request.params as { org: string; project: string };
      const orgRow = await resolveOrganization(db, org);
      const existing = await resolveProject(db, orgRow.id, project);
      const body = updateProjectRequestSchema.parse(request.body);
      const [row] = await db
        .update(projects)
        .set({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.artifactRetention !== undefined ? { artifactRetention: body.artifactRetention } : {}),
          updatedAt: new Date(),
        })
        .where(eq(projects.id, existing.id))
        .returning();
      if (row === undefined) throw new Error("update returned no row");
      await emit(db, {
        entityType: "project",
        entityId: existing.id,
        type: "project.updated",
        payload: { ...body },
      });
      return toProject(row, await resolveProduct(db, orgRow.id, row.productId));
    },
  );

  // Deleting a project cascades to its pipelines, runs and tickets.
  app.delete(
    "/api/orgs/:org/projects/:project",
    { preHandler: requirePermission("project:write") },
    async (request): Promise<{ status: "ok" }> => {
      const { org, project } = request.params as { org: string; project: string };
      const orgRow = await resolveOrganization(db, org);
      const existing = await resolveProject(db, orgRow.id, project);
      const repoIds = repositoryCacheDir === undefined ? [] : (await db.select({ id: repositories.id }).from(repositories)
        .where(eq(repositories.projectId, existing.id))).map(row => row.id);
      await db.transaction(async (tx) => {
        await tx.delete(events).where(and(eq(events.entityType, "project"), eq(events.entityId, existing.id)));
        await tx.delete(projects).where(eq(projects.id, existing.id));
      });
      await emit(db, {
        entityType: "organization",
        entityId: orgRow.id,
        type: "project.deleted",
        payload: { slug: existing.slug, name: existing.name },
      });
      if (repositoryCacheDir !== undefined) {
        await Promise.all(repoIds.map(id => removeRepositoryCache(repositoryCacheDir, id).catch(() => undefined)));
      }
      return { status: "ok" as const };
    },
  );
}
