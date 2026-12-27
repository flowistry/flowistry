import { sql } from "drizzle-orm";
import { check, type AnyPgColumn, boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { pipelineStates, type Graph, type NodeResult, type PipelineRun, type PipelineToolPreset, type TicketTrigger,
  type TicketStatusColor, type TicketStatusIcon } from "@flowistry/core";
import { projects } from "./projects.js";
import type { TicketAction } from "@flowistry/core";
import { boards, tickets } from "./tickets.js";

export const pipelineState = pgEnum("pipeline_state", pipelineStates);

/** Nested folders that group a project's pipelines. */
export const pipelineFolders = pgTable("pipeline_folders", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  parentId: uuid("parent_id").references((): AnyPgColumn => pipelineFolders.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  color: text("color").notNull().default("indigo"),
  icon: text("icon").notNull().default("📁"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, t => [
  index("pipeline_folders_project_idx").on(t.projectId),
  index("pipeline_folders_parent_idx").on(t.parentId),
]);
export type PipelineFolderRow = typeof pipelineFolders.$inferSelect;

export const pipelines = pgTable("pipelines", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  folderId: uuid("folder_id").references(() => pipelineFolders.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  icon: text("icon").$type<TicketStatusIcon>().notNull().default("zap"),
  color: text("color").$type<TicketStatusColor>().notNull().default("indigo"),
  revision: integer("revision").notNull().default(1),
  state: pipelineState("state").notNull().default("disabled"),
  favorite: boolean("favorite").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  /** Number of newest runs to retain; 0 keeps every run. */
  runRetention: integer("run_retention").notNull().default(0),
  automatedBy: uuid("automated_by"),
  graph: jsonb("graph").$type<Graph>().notNull(),
  toolPresets: jsonb("tool_presets").$type<PipelineToolPreset[]>().notNull().default([]),
}, t => [
  index("pipelines_project_idx").on(t.projectId),
  index("pipelines_folder_idx").on(t.folderId),
  index("pipelines_order_idx").on(t.projectId, t.folderId, t.sortOrder),
]);

export const ticketActions = pgTable("ticket_actions", {
  id: uuid("id").primaryKey().defaultRandom(),
  revision: uuid("revision").notNull().defaultRandom(),
  boardId: uuid("board_id").references(() => boards.id, { onDelete: "cascade" }),
  ticketId: uuid("ticket_id").references(() => tickets.id, { onDelete: "cascade" }),
  pipelineId: uuid("pipeline_id").notNull().references(() => pipelines.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  config: jsonb("config").$type<Omit<TicketAction, "key" | "pipelineId">>().notNull(),
}, t => [
  check("ticket_actions_scope", sql`num_nonnulls(${t.boardId}, ${t.ticketId}) = 1`),
  uniqueIndex("ticket_actions_board_id_key_key").on(t.boardId, t.key),
  uniqueIndex("ticket_actions_ticket_id_key_key").on(t.ticketId, t.key),
  index("ticket_actions_pipeline_idx").on(t.pipelineId),
]);

// A run row is also the queue item. Its graph is an immutable dispatch-time copy.
export const pipelineRuns = pgTable("pipeline_runs", {
  id: uuid("id").primaryKey(),
  pipelineId: uuid("pipeline_id").notNull().references(() => pipelines.id, { onDelete: "cascade" }),
  // Human-facing sequence, 1-based per pipeline: "… Run #7".
  number: integer("number").notNull(),
  requestedBy: uuid("requested_by").notNull(),
  sourceEvent: text("source_event").$type<TicketTrigger>(),
  /**
   * Ticket linked by a trigger, input, parent run or Link pipeline run to ticket node.
   * No foreign key on purpose: a run outlives its ticket, and `ticket.deleted` dispatches
   * after the row is gone.
   */
  ticketId: uuid("ticket_id"),
  // Historical identifier survives removal of the originating button.
  actionId: uuid("action_id"),
  /** Revision of the ticket action at the moment this run was launched. */
  actionRevision: uuid("action_revision"),
  actionKey: text("action_key"),
  actionLabel: text("action_label"),
  removeActionRevision: uuid("remove_action_revision"),
  /** Requested by a matching trigger or link node. Only active runs can hold a ticket lock. */
  preventManualChanges: boolean("prevent_manual_changes").notNull().default(false),
  parentRunId: uuid("parent_run_id"),
  ancestors: jsonb("ancestors").$type<string[]>().notNull().default([]),
  revision: integer("revision").notNull(),
  graph: jsonb("graph").$type<Graph>().notNull(),
  input: text("input").notNull(),
  /** Typed run inputs keyed by trigger field; null for graphs with a single text input. */
  values: jsonb("values").$type<Record<string, string>>(),
  /** Pipeline input node chosen to start this run; null keeps the legacy automatic entry behaviour. */
  inputNodeId: text("input_node_id"),
  // Live progress: the node the worker is inside, plus the run's clock.
  currentNode: text("current_node"),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }),
  finishedAt: timestamp("finished_at", { withTimezone: true, mode: "string" }),
  /** Refreshed while the worker owns the run; a stale one means that worker died. */
  heartbeatAt: timestamp("heartbeat_at", { withTimezone: true, mode: "string" }),
  status: text("status").$type<PipelineRun["status"]>().notNull().default("queued"),
  results: jsonb("results").$type<NodeResult[]>().notNull().default([]),
  error: text("error"),
  /** Runner scheduling and lease metadata. */
  poolId: uuid("pool_id"),
  claimedByManagerId: uuid("claimed_by_manager_id"),
  runnerId: text("runner_id"),
  runnerImageDigest: text("runner_image_digest"),
  leaseToken: uuid("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: "string" }),
  attempt: integer("attempt").notNull().default(1),
  lastEventSeq: integer("last_event_seq").notNull().default(0),
  cancelRequestedAt: timestamp("cancel_requested_at", { withTimezone: true, mode: "string" }),
  workspace: jsonb("workspace").$type<Record<string, unknown>>(),
  runnerLog: text("runner_log").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, t => [
  index("pipeline_runs_action_idx").on(t.ticketId, t.actionId, t.createdAt.desc()).where(sql`${t.actionId} is not null`),
  index("pipeline_runs_queue_idx").on(t.status, t.createdAt),
  index("pipeline_runs_parent_idx").on(t.parentRunId),
  index("pipeline_runs_history_idx").on(t.pipelineId, t.createdAt),
  index("pipeline_runs_ticket_idx").on(t.ticketId, t.createdAt),
  uniqueIndex("pipeline_runs_number_idx").on(t.pipelineId, t.number),
]);

export const modelHttpRequests = pgTable("model_http_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => pipelineRuns.id, { onDelete: "cascade" }),
  nodeId: text("node_id").notNull(),
  method: text("method").notNull(),
  url: text("url").notNull(),
  headers: jsonb("headers").$type<Record<string, string>>().notNull(),
  bodyBytes: integer("body_bytes").notNull(),
  chunks: text("chunks").array().notNull(),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }).notNull(),
  status: integer("status"),
  durationMs: integer("duration_ms"),
  error: text("error"),
  responseHeaders: jsonb("response_headers").$type<Record<string, string>>(),
  responseChunks: text("response_chunks").array(),
  responseBytes: integer("response_bytes"),
}, t => [index("model_http_requests_node_idx").on(t.runId, t.nodeId, t.startedAt)]);

export const modelHttpChunks = pgTable("model_http_chunks", {
  runId: uuid("run_id").notNull().references(() => pipelineRuns.id, { onDelete: "cascade" }),
  digest: text("digest").notNull(),
  content: text("content").notNull(),
}, t => [primaryKey({ columns: [t.runId, t.digest] })]);
