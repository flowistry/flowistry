import { boolean, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { organizations } from "./organizations.js";
import { projects } from "./projects.js";

/**
 * Project-scoped git connectors. The remote URL never carries credentials; an optional secret
 * (project- or organization-scoped) supplies HTTPS auth at sync time. The local bare mirror lives
 * outside the database in the runtime cache directory named by the repository id.
 */
export const repositories = pgTable(
  "repositories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    provider: text("provider").notNull().default("generic"),
    url: text("url").notNull(),
    authUsername: text("auth_username"),
    secretId: uuid("secret_id"),
    defaultBranch: text("default_branch").notNull(),
    createdBy: uuid("created_by").notNull(),
    updatedBy: uuid("updated_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("repositories_project_name_key").on(t.projectId, t.name),
    index("repositories_org_idx").on(t.orgId),
    index("repositories_project_idx").on(t.projectId),
    index("repositories_secret_idx").on(t.secretId),
  ],
);

/** Tracked branches for a connector; every row is fetched and refreshed by the sync loop. */
export const repositoryBranches = pgTable(
  "repository_branches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    repositoryId: uuid("repository_id").notNull().references(() => repositories.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    requireReview: boolean("require_review").notNull().default(false),
    isDefault: boolean("is_default").notNull().default(false),
    lastCommitSha: text("last_commit_sha"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true, mode: "string" }),
    syncStatus: text("sync_status").notNull().default("pending"),
    syncError: text("sync_error"),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("repository_branches_repo_name_key").on(t.repositoryId, t.name),
    index("repository_branches_repo_idx").on(t.repositoryId),
  ],
);

export type RepositoryRow = typeof repositories.$inferSelect;
export type RepositoryBranchRow = typeof repositoryBranches.$inferSelect;
