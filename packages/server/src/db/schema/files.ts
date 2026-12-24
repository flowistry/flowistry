import { index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { projects } from "./projects.js";

/** Uploads that feed pipeline runs (input images today, ticket attachments later). Stored inline. */
export const files = pgTable("files", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  uploadedBy: uuid("uploaded_by").notNull(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  /** Base64 without a data: prefix; this drizzle build has no bytea column. */
  data: text("data").notNull(),
  /** Decoded size in bytes, so listings never read `data`. */
  size: integer("size").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, t => [index("files_project_idx").on(t.projectId)]);
