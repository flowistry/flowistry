import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Instance-wide key/value settings (e.g. the "llm" connection). */
export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
});
