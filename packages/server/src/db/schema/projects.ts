import { integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { organizations } from "./organizations.js";
import { products } from "./products.js";

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    /** Scheduling pool for new runs; null blocks dispatch until assigned. */
    agentPoolId: uuid("agent_pool_id"),
    artifactRetention: integer("artifact_retention").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Slugs are scoped to their product, so `web` can exist in two products.
  (t) => [uniqueIndex("projects_product_slug_key").on(t.productId, t.slug)],
);
export type ProjectRow = typeof projects.$inferSelect;
