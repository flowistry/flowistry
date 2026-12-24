import { boolean, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/**
 * Roles are data, not code: orgs can define their own. Built-in roles are
 * seeded with `isSystem` = true and protected from deletion.
 * `permissions` holds catalog entries or wildcards (`task:*`, `*`).
 */
export const roles = pgTable(
  "roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    isSystem: boolean("is_system").notNull().default(false),
    permissions: text("permissions").array().notNull().default([]),
  },
  (t) => [uniqueIndex("roles_slug_key").on(t.slug)],
);
export type RoleRow = typeof roles.$inferSelect;
