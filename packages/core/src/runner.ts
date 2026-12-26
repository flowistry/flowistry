import { z } from "zod";
import type { Graph } from "./pipelines.js";
import type { NodeResult, PipelineRun } from "./pipelines.js";
import type { PipelineToolDefinition } from "./pipeline-tools.js";
import type { TicketTrigger } from "./nodes/ticket-source.js";

/** Limits the manager/server apply to one runner job. */
export interface RunnerLimits {
  jobTimeoutSeconds: number;
  maxOutputBytes: number;
  maxArtifactBytes: number;
}

export const DEFAULT_RUNNER_LIMITS: RunnerLimits = {
  jobTimeoutSeconds: 3_600,
  maxOutputBytes: 1_048_576,
  maxArtifactBytes: 52_428_800,
};

/** Container resources the manager assigns to this runner (used to label metrics limits). */
export interface RunnerResourceLimits {
  memoryMb: number;
  cpus: number;
}

/** Delivered to an idle runner over the manager's local socket, never as container env. */
export interface JobSpec {
  runId: string;
  projectId: string;
  pipelineId: string;
  runNumber: number;
  serverUrl: string;
  leaseToken: string;
  leaseTtlSeconds: number;
  requiresDind: boolean;
  runnerId: string;
  runnerImageDigest?: string | null | undefined;
  limits: RunnerLimits;
  resources?: RunnerResourceLimits | undefined;
}

export const jobSpecSchema = z.object({
  runId: z.uuid(),
  projectId: z.uuid(),
  pipelineId: z.uuid(),
  runNumber: z.number().int().positive(),
  serverUrl: z.string().min(1),
  leaseToken: z.string().min(1),
  leaseTtlSeconds: z.number().int().positive(),
  requiresDind: z.boolean(),
  runnerId: z.string().min(1).max(200),
  runnerImageDigest: z.string().nullable().optional(),
  limits: z.object({
    jobTimeoutSeconds: z.number().int().positive(),
    maxOutputBytes: z.number().int().positive(),
    maxArtifactBytes: z.number().int().positive(),
  }),
  resources: z.object({
    memoryMb: z.number().int().positive().max(1024 * 1024),
    cpus: z.number().positive().max(1024),
  }).optional(),
});

/** Scenario-flavoured alias used by the control protocol docs. */
export type RunnerJobSpec = JobSpec;

/** Frozen run snapshot fetched by a runner after accepting a job. */
export interface RunSnapshot {
  runId: string;
  projectId: string;
  pipelineId: string;
  runNumber: number;
  graph: Graph;
  input: string;
  values: Record<string, string> | null;
  /** Pipeline input node chosen to start this run; null keeps the legacy all-inputs entry behaviour. */
  inputNodeId: string | null;
  sourceEvent: TicketTrigger | null;
  ticketId: string | null;
  /** Only a direct action launch sets this, independently of a linked or inherited ticket. */
  action: { ticketId: string; key: string } | null;
  project: {
    id: string;
    orgId: string;
    name: string;
    slug: string;
  };
  defaultBoardId: string | null;
  requiresDind: boolean;
  limits: RunnerLimits;
  failureMarker: string;
  /** Pipeline tools referenced by Agent nodes in this run, frozen for the run's lifetime. */
  pipelineTools?: PipelineToolDefinition[] | undefined;
}

/** Ordered event envelope sent over the job-scoped reporting API. */
export const runnerEventTypes = [
  "run.started",
  "node.started",
  "node.finished",
  "log.chunk",
  "checklist.updated",
  "tool.call",
  "context",
  "run.finished",
] as const;
export type RunnerEventType = typeof runnerEventTypes[number];

export interface RunnerEvent {
  eventId: string;
  runId: string;
  seq: number;
  type: RunnerEventType;
  at: string;
  payload: Record<string, unknown>;
}

export const runnerEventSchema = z.object({
  eventId: z.string().min(1).max(200),
  runId: z.uuid(),
  seq: z.number().int().positive(),
  type: z.enum(runnerEventTypes),
  at: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
});

export const runnerEventBatchSchema = z.object({
  events: z.array(runnerEventSchema).min(1).max(500),
});

export interface RunnerHeartbeatRequest {
  runnerId?: string;
  currentNode?: string | null;
  progressNote?: string;
}
export interface RunnerHeartbeatResponse {
  ok: true;
  leaseExpiresAt: string;
  cancelRequested: boolean;
  serverTime: string;
}

export const runnerHeartbeatSchema = z.object({
  runnerId: z.string().max(200).optional(),
  currentNode: z.string().max(200).nullable().optional(),
  progressNote: z.string().max(500).optional(),
});

/**
 * One periodic resource sample for a run. Memory is the container's working set (cgroup usage
 * minus inactive page cache where available); workspace is the apparent size of the job workspace.
 */
export interface RunnerMetricSample {
  sampleId: string;
  at: string;
  memoryUsedBytes: number;
  memoryLimitBytes: number | null;
  workspaceBytes: number | null;
  diskAvailableBytes: number | null;
  diskTotalBytes: number | null;
}

export const runnerMetricSampleSchema = z.object({
  sampleId: z.uuid(),
  at: z.iso.datetime(),
  memoryUsedBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  memoryLimitBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
  workspaceBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),
  diskAvailableBytes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),
  diskTotalBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
});

export const runnerMetricsBatchSchema = z.object({
  samples: z.array(runnerMetricSampleSchema).min(1).max(120),
});
export type RunnerMetricsBatch = z.infer<typeof runnerMetricsBatchSchema>;

export interface WorkspaceSummary {
  repositoryId?: string;
  repositoryName?: string;
  baseSha?: string;
  branch?: string;
  headSha?: string;
  changedFiles?: string[];
  diffArtifactId?: string;
  dirty?: boolean;
}

export type RunnerFinishStatus = "succeeded" | "failed" | "cancelled";

export const runnerFinishSchema = z.object({
  status: z.enum(["succeeded", "failed", "cancelled"]),
  error: z.string().max(20_000).nullable().optional(),
  traceComplete: z.boolean().optional(),
  workspace: z.object({
    repositoryId: z.string().max(200).optional(),
    repositoryName: z.string().max(300).optional(),
    baseSha: z.string().max(200).optional(),
    branch: z.string().max(300).optional(),
    headSha: z.string().max(200).optional(),
    changedFiles: z.array(z.string().max(1000)).max(2_000).optional(),
    diffArtifactId: z.string().uuid().optional(),
    dirty: z.boolean().optional(),
  }).optional(),
  artifacts: z.array(z.object({
    kind: z.string().min(1).max(80),
    artifactId: z.uuid(),
    bytes: z.number().int().nonnegative().optional(),
  })).max(500).optional(),
});
export type RunnerFinishRequest = z.infer<typeof runnerFinishSchema>;

export interface RunnerFinishResponse {
  ok: true;
  status: PipelineRun["status"];
  alreadyFinished: boolean;
}

export interface RunArtifactSummary {
  id: string;
  runId: string;
  kind: string;
  name: string;
  contentType: string;
  size: number;
  checksum: string | null;
  createdAt: string;
}

/** Reserved branch namespace in repository mirrors holding branches pushed by runs. */
export const RUNNER_RUN_BRANCH_NAMESPACE = "flowistry/runs";

/** Prefix (under `refs/heads/`) that a run may push to in the local mirror cache. */
export function runnerRunRefPrefix(runId: string): string {
  return `refs/heads/${RUNNER_RUN_BRANCH_NAMESPACE}/${runId}/`;
}

/** Repository descriptor served from the local mirror cache; no upstream credentials are sent. */
export interface RunnerRepositoryDescriptor {
  id: string;
  name: string;
  provider: string;
  defaultBranch: string;
  branch: string;
  baseSha: string | null;
  branchSha: string | null;
}

/** Tracked branch availability after a merge refresh, without upstream credentials. */
export interface RunnerMergeBranch { name: string; error: string | null }

/** Ask the server to push a run-scoped cache ref to a branch on the upstream remote. */
export interface RunnerUpstreamPushRequest {
  ref: string;
  branch: string;
}
export const runnerUpstreamPushRequestSchema = z.object({
  ref: z.string().min(1).max(1000),
  branch: z.string().min(1).max(255),
});
export interface RunnerUpstreamPushResponse {
  ok: true;
  repository: string;
  branch: string;
  commitSha: string;
}

export const runnerArtifactSchema = z.object({
  kind: z.string().min(1).max(80),
  name: z.string().min(1).max(300),
  contentType: z.string().min(1).max(160).default("application/octet-stream"),
  data: z.string().min(1),
  checksum: z.string().max(128).optional(),
});

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  ok: boolean;
  timedOut: boolean;
  truncated: boolean;
  durationMs: number;
}

export interface CommandRequest {
  command: string;
  /** Optional workspace-relative root directory that confines cwd and serves as the default directory. */
  root?: string | undefined;
  cwd?: string | undefined;
  timeoutMs?: number | undefined;
  maxOutputBytes?: number | undefined;
  failOnNonZero?: boolean | undefined;
  requiresDind?: boolean | undefined;
  /** Called as output arrives so the runner can report bounded log chunks. */
  onOutput?: ((stream: "stdout" | "stderr", text: string) => void) | undefined;
}

export const commandRequestSchema = z.object({
  command: z.string().min(1).max(20_000),
  root: z.string().max(1000).optional(),
  cwd: z.string().max(2000).optional(),
  timeoutMs: z.number().int().positive().max(3_600_000).optional(),
  maxOutputBytes: z.number().int().positive().max(100_000_000).optional(),
  failOnNonZero: z.boolean().optional(),
  requiresDind: z.boolean().optional(),
});

export const runSnapshotSchema = z.object({
  runId: z.uuid(),
  projectId: z.uuid(),
  pipelineId: z.uuid(),
  runNumber: z.number().int().positive(),
  graph: z.custom<Graph>(),
  input: z.string(),
  values: z.record(z.string(), z.string()).nullable(),
  inputNodeId: z.string().nullable().default(null),
  sourceEvent: z.union([z.string(), z.null()]),
  ticketId: z.uuid().nullable(),
  action: z.object({ ticketId: z.uuid(), key: z.string() }).nullable().default(null),
  project: z.object({ id: z.uuid(), orgId: z.uuid(), name: z.string(), slug: z.string() }),
  defaultBoardId: z.uuid().nullable(),
  requiresDind: z.boolean(),
  limits: z.object({
    jobTimeoutSeconds: z.number().int().positive(),
    maxOutputBytes: z.number().int().positive(),
    maxArtifactBytes: z.number().int().positive(),
  }),
  failureMarker: z.string(),
});
