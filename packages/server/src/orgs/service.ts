import { and, eq, or } from "drizzle-orm";
import type { Organization, Product, Project } from "@flowistry/core";
import type { Db } from "../db/client.js";
import {
  organizations, products, projects, type OrganizationRow, type ProductRow, type ProjectRow,
} from "../db/schema/index.js";
import { AuthError } from "../auth/service.js";

export function toOrganization(row: OrganizationRow): Organization {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toProduct(row: ProductRow, projectCount = 0): Product {
  return {
    id: row.id,
    orgId: row.orgId,
    slug: row.slug,
    name: row.name,
    description: row.description,
    projectCount,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toProject(row: ProjectRow, product: Pick<ProductRow, "id" | "slug" | "name">): Project {
  return {
    id: row.id,
    orgId: row.orgId,
    productId: row.productId,
    productSlug: product.slug,
    productName: product.name,
    slug: row.slug,
    name: row.name,
    description: row.description,
    agentPoolId: row.agentPoolId,
    artifactRetention: row.artifactRetention,
    createdAt: row.createdAt.toISOString(),
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Accepts slug or id; 404 when unknown. (Non-uuid strings never hit the id column.) */
export async function resolveOrganization(db: Db, idOrSlug: string): Promise<OrganizationRow> {
  const cond = UUID_RE.test(idOrSlug)
    ? or(eq(organizations.id, idOrSlug), eq(organizations.slug, idOrSlug))
    : eq(organizations.slug, idOrSlug);
  const rows = await db.select().from(organizations).where(cond).limit(1);
  const row = rows[0];
  if (row === undefined) throw new AuthError(404, "organization not found");
  return row;
}

/** A product inside an organization, by slug or id. */
export async function resolveProduct(db: Db, orgId: string, idOrSlug: string): Promise<ProductRow> {
  const cond = UUID_RE.test(idOrSlug)
    ? or(eq(products.id, idOrSlug), eq(products.slug, idOrSlug))
    : eq(products.slug, idOrSlug);
  const [row] = await db.select().from(products)
    .where(and(cond, eq(products.orgId, orgId))).limit(1);
  if (row === undefined) throw new AuthError(404, "product not found");
  return row;
}

/**
 * A project by id, or by slug when that slug is unambiguous in the organization. Addressing a
 * project by id is what the app does; slug lookups exist for old links and the CLI.
 */
export async function resolveProject(db: Db, orgId: string, idOrSlug: string): Promise<ProjectRow> {
  if (UUID_RE.test(idOrSlug)) {
    const [row] = await db.select().from(projects)
      .where(and(eq(projects.id, idOrSlug), eq(projects.orgId, orgId))).limit(1);
    if (row === undefined) throw new AuthError(404, "project not found");
    return row;
  }
  const rows = await db.select().from(projects)
    .where(and(eq(projects.slug, idOrSlug), eq(projects.orgId, orgId))).limit(2);
  if (rows.length === 0) throw new AuthError(404, "project not found");
  if (rows.length > 1)
    throw new AuthError(409, "Several projects have that slug in this organization. Open the project through its product.");
  return rows[0]!;
}

/** A project addressed the way URLs address it: product slug first, then project slug. */
export async function resolveProjectInProduct(
  db: Db, orgId: string, productRef: string, projectRef: string,
): Promise<{ row: ProjectRow; product: ProductRow }> {
  const product = await resolveProduct(db, orgId, productRef);
  const cond = UUID_RE.test(projectRef)
    ? or(eq(projects.id, projectRef), eq(projects.slug, projectRef))
    : eq(projects.slug, projectRef);
  const [row] = await db.select().from(projects)
    .where(and(cond, eq(projects.productId, product.id))).limit(1);
  if (row === undefined) throw new AuthError(404, "project not found");
  return { row, product };
}
