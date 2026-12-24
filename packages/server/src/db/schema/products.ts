import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { organizations } from "./organizations.js";

/**
 * A product groups the projects that make it up — `frontend`, `backend`, `infra` — and is the unit
 * that will later carry shared memory, members and cross-project pipelines. Projects are unique by
 * slug inside their product, so two products can each own a `web` project.
 */
export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    uniqueIndex("products_org_slug_key").on(t.orgId, t.slug),
    index("products_org_idx").on(t.orgId),
  ],
);
export type ProductRow = typeof products.$inferSelect;
