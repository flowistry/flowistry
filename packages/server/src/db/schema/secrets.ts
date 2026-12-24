import { sql } from "drizzle-orm";
import { index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { organizations } from "./organizations.js";
import { projects } from "./projects.js";

/**
 * Write-only secrets, scoped either to an organization (projectId null) or to one project.
 * Only metadata lives here; encrypted values and key material live in `secret_versions`.
 * Uniqueness is per scope: org-wide names are unique per organization, project names per project.
 */
export const secrets = pgTable(
  "secrets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    kind: text("kind").notNull().default("other"),
    currentVersion: integer("current_version").notNull().default(1),
    /** Safe display fragment (last characters) or null for short/multiline values. */
    valueHint: text("value_hint"),
    createdBy: uuid("created_by").notNull(),
    updatedBy: uuid("updated_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    rotatedAt: timestamp("rotated_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("secrets_org_name_key").on(t.orgId, t.name).where(sql`${t.projectId} is null`),
    uniqueIndex("secrets_project_name_key").on(t.projectId, t.name).where(sql`${t.projectId} is not null`),
    index("secrets_org_idx").on(t.orgId),
    index("secrets_project_idx").on(t.projectId),
  ],
);

/**
 * One encrypted version of a secret. Each value gets its own random data key (AES-256-GCM);
 * that data key is wrapped by the instance master key (also AES-256-GCM). AAD binds both layers
 * to the secret's identity, version and scope, so ciphertext cannot be swapped between rows.
 */
export const secretVersions = pgTable(
  "secret_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    secretId: uuid("secret_id").notNull().references(() => secrets.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    valueCiphertext: text("value_ciphertext").notNull(),
    valueIv: text("value_iv").notNull(),
    valueTag: text("value_tag").notNull(),
    wrappedDek: text("wrapped_dek").notNull(),
    wrappedDekIv: text("wrapped_dek_iv").notNull(),
    wrappedDekTag: text("wrapped_dek_tag").notNull(),
    /** Fingerprint of the master key that wrapped this version's data key. */
    kekId: text("kek_id").notNull(),
    createdBy: uuid("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    retiredAt: timestamp("retired_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    uniqueIndex("secret_versions_secret_version_key").on(t.secretId, t.version),
    index("secret_versions_secret_idx").on(t.secretId),
  ],
);

export type SecretRow = typeof secrets.$inferSelect;
export type SecretVersionRow = typeof secretVersions.$inferSelect;
