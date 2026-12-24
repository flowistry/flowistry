import { bigint, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Append-only event log — cursor-addressable replay for sync + live streams.
 * Mirrors the FlowistryEvent contract in @flowistry/core.
 */
export const events = pgTable("events", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),
  ts: timestamp("ts", { withTimezone: true }).notNull().defaultNow(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  type: text("type").notNull(),
  payload: jsonb("payload").notNull().$type<Record<string, unknown>>(),
});
export type EventRow = typeof events.$inferSelect;
