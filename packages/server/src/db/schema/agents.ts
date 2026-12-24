import { bigint, boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { AgentManagerResources, AgentRunnerInfo } from "@flowistry/core";
import { pipelineRuns } from "./pipelines.js";
import { projects } from "./projects.js";

/** Scheduling/trust boundaries. Projects point at one pool; managers enroll into one pool. */
export const agentPools = pgTable("agent_pools", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  enrollmentTokenHash: text("enrollment_token_hash"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, t => [uniqueIndex("agent_pools_name_key").on(t.name)]);
export type AgentPoolRow = typeof agentPools.$inferSelect;

/** One Agent Manager process per VM (or local dev); credentials are hashed server-side. */
export const agentManagers = pgTable("agent_managers", {
  id: uuid("id").primaryKey().defaultRandom(),
  poolId: uuid("pool_id").notNull().references(() => agentPools.id, { onDelete: "restrict" }),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull(),
  version: text("version"),
  status: text("status").notNull().default("offline"),
  draining: boolean("draining").notNull().default(false),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: "string" }),
  maxRunners: integer("max_runners").notNull().default(1),
  minIdleRunners: integer("min_idle_runners").notNull().default(0),
  readyRunners: integer("ready_runners").notNull().default(0),
  busyRunners: integer("busy_runners").notNull().default(0),
  startingRunners: integer("starting_runners").notNull().default(0),
  capabilities: jsonb("capabilities").$type<string[]>().notNull().default([]),
  runnerImage: text("runner_image"),
  runnerImageDigest: text("runner_image_digest"),
  optionalProfiles: jsonb("optional_profiles").$type<unknown[]>().notNull().default([]),
  resources: jsonb("resources").$type<AgentManagerResources>().notNull().default({}),
  runners: jsonb("runners").$type<AgentRunnerInfo[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "string" }),
}, t => [
  uniqueIndex("agent_managers_pool_name_key").on(t.poolId, t.name),
  uniqueIndex("agent_managers_token_hash_key").on(t.tokenHash),
]);
export type AgentManagerRow = typeof agentManagers.$inferSelect;

/** Logs, diffs and other files uploaded by a run (stored inline for simple self-hosted installs). */
export const runArtifacts = pgTable("run_artifacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => pipelineRuns.id, { onDelete: "cascade" }),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  checksum: text("checksum"),
  data: text("data").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
});

/** Time-series resource samples posted by a runner while it executes a job. */
export const runMetricSamples = pgTable("run_metric_samples", {
  id: uuid("id").primaryKey(),
  runId: uuid("run_id").notNull().references(() => pipelineRuns.id, { onDelete: "cascade" }),
  at: timestamp("at", { withTimezone: true, mode: "string" }).notNull(),
  memoryUsedBytes: bigint("memory_used_bytes", { mode: "number" }).notNull(),
  memoryLimitBytes: bigint("memory_limit_bytes", { mode: "number" }),
  workspaceBytes: bigint("workspace_bytes", { mode: "number" }),
  diskAvailableBytes: bigint("disk_available_bytes", { mode: "number" }),
  diskTotalBytes: bigint("disk_total_bytes", { mode: "number" }),
}, t => [index("run_metric_samples_run_at_idx").on(t.runId, t.at)]);
