import { index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import {
  DEFAULT_TTL_DAYS, memoryEntryStatuses, memoryKinds, memorySourceTypes,
} from "@flowistry/core";
import { projects } from "./projects.js";

export const memoryKind = pgEnum("memory_kind", memoryKinds);
export const memoryStatus = pgEnum("memory_status", memoryEntryStatuses);
export const memorySource = pgEnum("memory_source", memorySourceTypes);

/**
 * One project's memory: typed facts and sectioned pages a pipeline can ask for by key. Every row
 * carries where it came from and when it was last confirmed, so a run can refuse stale knowledge
 * instead of trusting it silently.
 */
export const memoryEntries = pgTable("memory_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  kind: memoryKind("kind").notNull(),
  key: text("key").notNull(),
  title: text("title").notNull(),
  summary: text("summary").notNull().default(""),
  value: text("value"),
  sections: jsonb("sections").$type<Record<string, string>>().notNull().default({}),
  sourceType: memorySource("source_type").notNull().default("manual"),
  status: memoryStatus("status").notNull().default("active"),
  verifiedAt: timestamp("verified_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  ttlDays: integer("ttl_days").notNull().default(DEFAULT_TTL_DAYS.fact),
  updatedBy: uuid("updated_by"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, t => [
  uniqueIndex("memory_entries_project_key_idx").on(t.projectId, t.key),
  index("memory_entries_project_kind_idx").on(t.projectId, t.kind),
]);
