import { index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { FieldSettings, FieldValues, TicketApproval } from "@flowistry/core";
import type { Ticket, TicketCommentAuthorType, TicketStatusColor, TicketStatusIcon, TicketType } from "@flowistry/core";
import { projects } from "./projects.js";

// Project boards. Every project starts with one default board; statuses, types and tickets belong
// to a board. Names are unique per project per board (for columns/types), not per project.
export const boards = pgTable("boards", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  icon: text("icon").$type<TicketStatusIcon>().notNull().default("kanban"),
  color: text("color").$type<TicketStatusColor>().notNull().default("indigo"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [
  uniqueIndex("boards_project_name_key").on(t.projectId, t.name),
  index("boards_project_idx").on(t.projectId),
]);

// Per-board board columns. Seeded lazily (see tickets/routes.ts) so new boards
// and projects created before the board exist get defaults on first use.
export const ticketStatuses = pgTable("ticket_statuses", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull(),
  icon: text("icon").$type<TicketStatusIcon>().notNull().default("circle-dashed"),
  color: text("color").$type<TicketStatusColor>().notNull().default("slate"),
}, t => [
  uniqueIndex("ticket_statuses_board_name_idx").on(t.boardId, t.name),
  index("ticket_statuses_board_idx").on(t.boardId, t.sortOrder),
]);

// Per-board ticket kinds, same idea as columns: each board names its own.
export const ticketTypes = pgTable("ticket_types", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull(),
  icon: text("icon").$type<TicketStatusIcon>().notNull().default("circle-dot"),
  color: text("color").$type<TicketStatusColor>().notNull().default("slate"),
}, t => [
  uniqueIndex("ticket_types_board_name_idx").on(t.boardId, t.name),
  index("ticket_types_order_idx").on(t.boardId, t.sortOrder),
]);

export const tickets = pgTable("tickets", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  boardId: uuid("board_id").notNull().references(() => boards.id, { onDelete: "cascade" }),
  number: integer("number").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  statusId: uuid("status_id").notNull().references(() => ticketStatuses.id, { onDelete: "restrict" }),
  typeId: uuid("type_id").notNull().references(() => ticketTypes.id, { onDelete: "restrict" }),
  labels: text("labels").array().notNull().default([]),
  fields: jsonb("fields").$type<FieldValues>().notNull().default({}),
  fieldRevision: integer("field_revision").notNull().default(0),
  createdBy: uuid("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, t => [
  uniqueIndex("tickets_number_idx").on(t.projectId, t.number),
  index("tickets_board_idx").on(t.projectId, t.boardId, t.statusId, t.number),
]);

// Ticket comment threads. Manual comments hang off the writing user; pipeline comments record the
// run and pipeline that posted them so the ticket page can label them without a live join.
export const ticketComments = pgTable("ticket_comments", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  authorType: text("author_type").$type<TicketCommentAuthorType>().notNull().default("user"),
  authorId: uuid("author_id"),
  authorName: text("author_name").notNull(),
  pipelineId: uuid("pipeline_id"),
  runId: uuid("run_id"),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, t => [
  index("ticket_comments_ticket_idx").on(t.ticketId, t.createdAt),
]);

export type BoardRow = typeof boards.$inferSelect;
export type TicketRow = typeof tickets.$inferSelect;
export type TicketStatusRow = typeof ticketStatuses.$inferSelect;
export type TicketTypeRow = typeof ticketTypes.$inferSelect;
export type TicketCommentRow = typeof ticketComments.$inferSelect;

export const ticketApprovals = pgTable("ticket_approvals", {
  id: uuid("id").primaryKey().defaultRandom(),
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  key: text("key").notNull(), title: text("title").notNull(), description: text("description").notNull(),
  revision: integer("revision").notNull().default(1),
  status: text("status").$type<TicketApproval["status"]>().notNull().default("pending"),
  source: jsonb("source").$type<TicketApproval["source"]>().notNull(),
  items: jsonb("items").$type<TicketApproval["items"]>().notNull(),
  cancelledBy: jsonb("cancelled_by").$type<NonNullable<TicketApproval["cancelledBy"]>>(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, t => [index("ticket_approvals_ticket_idx").on(t.ticketId, t.createdAt)]);

export const ticketFieldSettings = pgTable("ticket_field_settings", {
  projectId: uuid("project_id").primaryKey().references(() => projects.id, { onDelete: "cascade" }),
  settings: jsonb("settings").$type<FieldSettings>().notNull(),
});

const provenance = () => ({
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").notNull(), authorName: text("author_name").notNull(),
  pipelineId: uuid("pipeline_id"), runId: uuid("run_id"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
});
export const fieldHistory = pgTable("ticket_field_history", {
  ...provenance(), revision: integer("revision").notNull(),
  before: jsonb("before_values").$type<FieldValues>().notNull(),
  after: jsonb("after_values").$type<FieldValues>().notNull(),
}, t => [primaryKey({ columns: [t.ticketId, t.revision] })]);
export const ticketArtifactVersions = pgTable("ticket_artifact_versions", {
  ticketId: uuid("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  key: text("key").notNull(), version: integer("version").notNull(),
}, t => [primaryKey({ columns: [t.ticketId, t.key] })]);
export const ticketArtifacts = pgTable("ticket_artifacts", {
  ...provenance(), id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull(), version: integer("version").notNull(), name: text("name").notNull(),
  description: text("description").notNull(), metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull(),
  contentType: text("content_type").notNull(), size: integer("size").notNull(),
  checksum: text("checksum").notNull(), data: text("data").notNull(),
}, t => [uniqueIndex("ticket_artifacts_ticket_id_key_version_key").on(t.ticketId, t.key, t.version)]);
