import { count } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { organizations, products, projects } from "../db/schema/index.js";

/**
 * Seed a "Default" organization with a product and a project on first boot, so
 * a fresh server has a place to work in (mirrors the bootstrap-admin pattern).
 */
export async function seedDefaultOrganization(db: Db): Promise<void> {
  const total = await db.select({ n: count() }).from(organizations);
  if ((total[0]?.n ?? 0) > 0) return;

  const [org] = await db
    .insert(organizations)
    .values({ slug: "default", name: "Default", description: "Seeded on first boot." })
    .returning();
  if (org === undefined) return;
  const [product] = await db.insert(products).values({
    orgId: org.id, slug: "flowistry", name: "Flowistry", description: "Where Flowistry builds herself.",
  }).returning();
  if (product === undefined) return;
  await db.insert(projects).values({
    orgId: org.id,
    productId: product.id,
    slug: "flowistry",
    name: "Flowistry",
    description: "Where Flowistry builds herself.",
  });
}
