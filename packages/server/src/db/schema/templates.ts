import { pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { projects } from "./projects.js";

/**
 * Reusable template text a project keeps, so the same instruction is written once instead of
 * pasted into every pipeline. Its `{{ … }}` slots are resolved by whichever node field inserts
 * them, so one saved prompt works in an LLM call or an If / else comparison.
 */
export const promptTemplates = pgTable("prompt_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  text: text("text").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, t => [uniqueIndex("prompt_templates_project_name_idx").on(t.projectId, t.name)]);
