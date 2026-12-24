import { z } from "zod";

/** Agent pools are scheduling/trust boundaries; projects are assigned to one pool. */
export interface AgentPool {
  id: string;
  name: string;
  description: string;
  /** Enrollment token was generated; rotating replaces it. The raw value is only shown once. */
  hasEnrollmentToken: boolean;
  managerCount: number;
  onlineManagerCount: number;
  projectCount: number;
  createdAt: string;
  updatedAt: string;
}

export const agentPoolNameSchema = z.string().trim().min(1).max(80);
export const createAgentPoolSchema = z.object({
  name: agentPoolNameSchema,
  description: z.string().trim().max(1000).optional(),
});
export type CreateAgentPoolRequest = z.infer<typeof createAgentPoolSchema>;

export const updateAgentPoolSchema = z.object({
  name: agentPoolNameSchema.optional(),
  description: z.string().trim().max(1000).optional(),
}).refine(v => v.name !== undefined || v.description !== undefined, "Supply a pool change.");
export type UpdateAgentPoolRequest = z.infer<typeof updateAgentPoolSchema>;

export interface CreatedAgentPoolEnrollment {
  pool: AgentPool;
  /** Raw enrollment token, returned once when generated/rotated. */
  enrollmentToken: string;
}

export const agentManagerStatuses = ["healthy", "degraded", "draining", "offline"] as const;
export type AgentManagerStatus = typeof agentManagerStatuses[number];

export interface AgentRunnerInfo {
  /** Ephemeral runner id assigned by the manager (one job per runner). */
  runnerId: string;
  status: "starting" | "ready" | "busy";
  /** The run currently assigned to this runner, if busy. */
  runId: string | null;
  /** When the manager created (or adopted) this runner container. */
  createdAt: string | null;
}

export interface AgentManagerInfo {
  id: string;
  poolId: string;
  poolName?: string;
  name: string;
  version: string | null;
  status: AgentManagerStatus;
  lastSeenAt: string | null;
  maxRunners: number;
  minIdleRunners: number;
  readyRunners: number;
  busyRunners: number;
  startingRunners: number;
  capabilities: string[];
  runnerImage: string | null;
  runnerImageDigest: string | null;
  optionalProfiles: unknown[];
  resources: AgentManagerResources;
  activeRuns?: AgentManagerActiveRun[];
  /** Current local runner containers reported by the manager heartbeat. */
  runners: AgentRunnerInfo[];
  revokedAt: string | null;
  createdAt: string;
}

export interface AgentManagerResources {
  availableMemoryMb?: number;
  availableDiskGb?: number;
  cpus?: number;
  loadAverage?: number[];
  [key: string]: unknown;
}

export interface AgentManagerActiveRun {
  runId: string;
  runnerId: string | null;
  pipelineId: string;
  projectId: string;
  runNumber: number;
  startedAt: string | null;
}

export interface AgentPoolListResponse {
  items: AgentPool[];
}

const agentRunnerInfoSchema = z.object({
  runnerId: z.string().trim().min(1).max(200),
  status: z.enum(["starting", "ready", "busy"]),
  runId: z.uuid().nullable(),
  createdAt: z.string().max(100).nullable(),
});

export const agentManagerHeartbeatSchema = z.object({
  version: z.string().max(100).optional(),
  status: z.enum(agentManagerStatuses).optional(),
  maxRunners: z.number().int().min(1).max(500).optional(),
  minIdleRunners: z.number().int().min(0).max(500).optional(),
  readyRunners: z.number().int().min(0).max(500).optional(),
  busyRunners: z.number().int().min(0).max(500).optional(),
  startingRunners: z.number().int().min(0).max(500).optional(),
  capabilities: z.array(z.string().max(80)).max(50).optional(),
  runnerImage: z.string().max(300).nullable().optional(),
  runnerImageDigest: z.string().max(300).nullable().optional(),
  optionalProfiles: z.array(z.unknown()).max(20).optional(),
  resources: z.record(z.string(), z.unknown()).optional(),
  runners: z.array(agentRunnerInfoSchema).max(500).optional(),
});
export type AgentManagerHeartbeat = z.infer<typeof agentManagerHeartbeatSchema>;

export const agentManagerRegisterSchema = z.object({
  name: z.string().trim().min(1).max(100),
  pool: z.string().trim().min(1).max(120),
  enrollmentToken: z.string().min(1).max(500),
  version: z.string().max(100).optional(),
  maxRunners: z.number().int().min(1).max(500).optional(),
  minIdleRunners: z.number().int().min(0).max(500).optional(),
  capabilities: z.array(z.string().max(80)).max(50).optional(),
  runnerImage: z.string().max(300).nullable().optional(),
  runnerImageDigest: z.string().max(300).nullable().optional(),
  resources: z.record(z.string(), z.unknown()).optional(),
});
export type AgentManagerRegisterRequest = z.infer<typeof agentManagerRegisterSchema>;

export interface AgentManagerRegisterResponse {
  manager: AgentManagerInfo;
  /** Long-lived per-manager credential; stored with restricted permissions by the manager. */
  managerToken: string;
}

export const agentManagerClaimSchema = z.object({
  runnerId: z.string().trim().min(1).max(200),
  requiresDind: z.boolean().optional(),
});
export type AgentManagerClaimRequest = z.infer<typeof agentManagerClaimSchema>;

export interface AgentManagerClaimResponse {
  assignment: AgentManagerJobAssignment | null;
}
export interface AgentManagerJobAssignment {
  runId: string;
  projectId: string;
  pipelineId: string;
  runNumber: number;
  leaseToken: string;
  leaseTtlSeconds: number;
  requiresDind: boolean;
  limits: {
    jobTimeoutSeconds: number;
    maxOutputBytes: number;
    maxArtifactBytes: number;
  };
  runnerImageDigest: string | null;
}

export const agentManagerRunnerExitedSchema = z.object({
  runnerId: z.string().trim().min(1).max(200),
  runId: z.uuid().nullable().optional(),
  exitCode: z.number().int().nullable().optional(),
});
export type AgentManagerRunnerExitedRequest = z.infer<typeof agentManagerRunnerExitedSchema>;

export const setProjectAgentPoolSchema = z.object({
  agentPoolId: z.uuid().nullable(),
});
export type SetProjectAgentPoolRequest = z.infer<typeof setProjectAgentPoolSchema>;

/** Oldest heartbeat that still counts as online, in milliseconds. */
export const MANAGER_ONLINE_MS = 60_000;
/** How often a runner renews its job lease and the server extends it, in seconds. */
export const RUNNER_LEASE_TTL_SECONDS = 45;
