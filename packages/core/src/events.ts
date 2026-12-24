import { z } from "zod";

/**
 * Append-only event log — the substrate for sync (cursor-addressable replay)
 * and the dashboard's live stream. Mirrors the `events` table (server/schema.ts).
 */

export const eventEntityTypeSchema = z.enum([
  "organization",
  "project",
  "task",
  "stage_run",
  "agent_run",
  "skill",
  "repo",
  "worker",
  "user",
  "api_token",
  "secret",
]);
export type EventEntityType = z.infer<typeof eventEntityTypeSchema>;

export const eventTypeNameSchema = z.enum([
  "organization.created",
  "organization.updated",
  "organization.deleted",
  "project.created",
  "project.updated",
  "project.deleted",
  "pipeline.created",
  "pipeline.updated",
  "pipeline.deleted",
  "pipeline.run_queued",
  "pipeline.run_finished",
  "ticket.created",
  "ticket.updated",
  "ticket.moved",
  "ticket.edited",
  "ticket.actions_changed",
  "ticket.deleted",
  "task.created",
  "task.status_changed",
  "stage_run.started",
  "stage_run.finished",
  "agent_run.started",
  "agent_run.message",
  "agent_run.tool_call",
  "agent_run.finished",
  "worker.heartbeat",
  "user.created",
  "user.updated",
  "user.login",
  "api_token.created",
  "api_token.revoked",
  "secret.created",
  "secret.updated",
  "secret.rotated",
  "secret.deleted",
  "repo.created",
  "repo.updated",
  "repo.deleted",
  "repo.branches_updated",
  "repo.synced",
]);
export type EventTypeName = z.infer<typeof eventTypeNameSchema>;

export const flowistryEventSchema = z.object({
  cursor: z.number().int().nonnegative(),
  ts: z.iso.datetime(),
  entityType: eventEntityTypeSchema,
  entityId: z.string(),
  type: eventTypeNameSchema,
  payload: z.record(z.string(), z.unknown()),
});
export type FlowistryEvent = z.infer<typeof flowistryEventSchema>;
