import { finishReviewChecks } from "../reviews/service.js";
import { randomBytes } from "node:crypto";
import { and, asc, eq, isNotNull, lt, or, sql } from "drizzle-orm";
import {
  MANAGER_ONLINE_MS, RUN_QUEUE_CHANNEL,
  type AgentManagerActiveRun, type AgentManagerInfo, type AgentManagerResources, type AgentManagerStatus,
  type AgentPool,
} from "@flowistry/core";
import type { Db } from "../db/client.js";
import { agentManagers, agentPools, pipelineRuns, pipelines, projects, type AgentManagerRow, type AgentPoolRow } from "../db/schema/index.js";
import { hashToken } from "../auth/tokens.js";
import { emit } from "../events/repository.js";

export const ENROLLMENT_TOKEN_PREFIX = "flowistry_pool_";
export const MANAGER_TOKEN_PREFIX = "flowistry_manager_";

export interface GeneratedToken {
  raw: string;
  hash: string;
}

export function generateEnrollmentToken(): GeneratedToken {
  const raw = `${ENROLLMENT_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { raw, hash: hashToken(raw) };
}

export function generateManagerToken(): GeneratedToken {
  const raw = `${MANAGER_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { raw, hash: hashToken(raw) };
}

export function toEffectiveManagerStatus(row: Pick<AgentManagerRow, "status" | "draining" | "revokedAt" | "lastSeenAt">): AgentManagerStatus {
  if (row.revokedAt !== null) return "offline";
  const seen = row.lastSeenAt === null ? 0 : new Date(row.lastSeenAt).getTime();
  if (seen === 0 || Date.now() - seen > MANAGER_ONLINE_MS) return "offline";
  if (row.draining) return "draining";
  if (row.status === "draining" || row.status === "degraded" || row.status === "healthy") return row.status;
  return "healthy";
}

export function toManagerInfo(
  row: AgentManagerRow,
  poolName?: string,
  activeRuns?: AgentManagerActiveRun[],
): AgentManagerInfo {
  return {
    id: row.id,
    poolId: row.poolId,
    ...(poolName !== undefined ? { poolName } : {}),
    name: row.name,
    version: row.version,
    status: toEffectiveManagerStatus(row),
    lastSeenAt: row.lastSeenAt,
    maxRunners: row.maxRunners,
    minIdleRunners: row.minIdleRunners,
    readyRunners: row.readyRunners,
    busyRunners: row.busyRunners,
    startingRunners: row.startingRunners,
    capabilities: row.capabilities,
    runnerImage: row.runnerImage,
    runnerImageDigest: row.runnerImageDigest,
    optionalProfiles: row.optionalProfiles,
    resources: (row.resources ?? {}) as AgentManagerResources,
    ...(activeRuns !== undefined ? { activeRuns } : {}),
    runners: row.runners ?? [],
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
  };
}

export async function poolInfo(db: Db, row: AgentPoolRow): Promise<AgentPool> {
  const managerRows = await db.select({
    status: agentManagers.status, lastSeenAt: agentManagers.lastSeenAt,
    revokedAt: agentManagers.revokedAt, draining: agentManagers.draining,
  }).from(agentManagers).where(eq(agentManagers.poolId, row.id));
  const projectRows = await db.select({ id: projects.id }).from(projects).where(eq(projects.agentPoolId, row.id));
  const onlineManagerCount = managerRows.filter(manager => toEffectiveManagerStatus(manager) !== "offline").length;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    hasEnrollmentToken: row.enrollmentTokenHash !== null,
    managerCount: managerRows.length,
    onlineManagerCount,
    projectCount: projectRows.length,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function activeRunsForManager(db: Db, managerId: string): Promise<AgentManagerActiveRun[]> {
  const rows = await db.select({
    runId: pipelineRuns.id,
    runnerId: pipelineRuns.runnerId,
    pipelineId: pipelineRuns.pipelineId,
    projectId: pipelines.projectId,
    runNumber: pipelineRuns.number,
    startedAt: pipelineRuns.startedAt,
  }).from(pipelineRuns)
    .innerJoin(pipelines, eq(pipelines.id, pipelineRuns.pipelineId))
    .where(and(eq(pipelineRuns.status, "running"), eq(pipelineRuns.claimedByManagerId, managerId)))
    .orderBy(asc(pipelineRuns.startedAt), asc(pipelineRuns.id));
  return rows;
}

export async function findManagerByToken(db: Db, rawToken: string): Promise<AgentManagerRow | undefined> {
  const [row] = await db.select().from(agentManagers)
    .where(eq(agentManagers.tokenHash, hashToken(rawToken))).limit(1);
  if (row === undefined || row.revokedAt !== null) return undefined;
  return row;
}

export function extractBearer(header: string | undefined): string | undefined {
  if (header === undefined || !header.startsWith("Bearer ")) return undefined;
  const token = header.slice("Bearer ".length).trim();
  return token === "" ? undefined : token;
}

/** True when the immutable graph snapshot asks for nested Docker access. */
export function graphRequiresDind(graph: unknown): boolean {
  const nodes = (graph as { nodes?: unknown[] } | null)?.nodes;
  if (!Array.isArray(nodes)) return false;
  return nodes.some(node => {
    if (node === null || typeof node !== "object") return false;
    const record = node as Record<string, unknown>;
    // Docker nodes always need the DinD sidecar, regardless of saved optional flags.
    if (record.kind === "docker.build" || record.kind === "docker.run") return true;
    if (record.requiresDind !== true) return false;
    if (record.kind === "command" || record.kind === "agent" || record.kind === "tools") return true;
    return false;
  });
}

export async function markManagerOffline(db: Db): Promise<number> {
  const cutoff = new Date(Date.now() - MANAGER_ONLINE_MS).toISOString();
  const result = await db.update(agentManagers).set({ status: "offline" })
    .where(and(sql`${agentManagers.status} <> 'offline'`, or(lt(agentManagers.lastSeenAt, cutoff), sql`${agentManagers.lastSeenAt} is null`)))
    .returning({ id: agentManagers.id });
  return result.length;
}

/** Interrupts a running assignment promptly when its manager reports the runner exited. */
export async function interruptRun(db: Db, input: { runId: string; managerId: string; runnerId?: string; message: string }): Promise<boolean> {
  return db.transaction(async tx => {
    const [run] = await tx.select().from(pipelineRuns).where(eq(pipelineRuns.id, input.runId)).for("update");
    if (run === undefined || run.status !== "running" || run.claimedByManagerId !== input.managerId) return false;
    if (input.runnerId !== undefined && run.runnerId !== input.runnerId) return false;
    await tx.update(pipelineRuns).set({
      status: "interrupted", error: input.message, finishedAt: new Date().toISOString(),
      heartbeatAt: null, leaseExpiresAt: null,
    }).where(eq(pipelineRuns.id, run.id));
    await finishReviewChecks(tx, run, "interrupted");
    await emit(tx, {
      entityType: "project", entityId: (await projectOfPipeline(tx, run.pipelineId)) ?? run.pipelineId,
      type: "pipeline.run_finished", payload: { pipelineId: run.pipelineId, runId: run.id, status: "interrupted" },
    });
    return true;
  });
}

async function projectOfPipeline(db: Pick<Db, "select">, pipelineId: string): Promise<string | undefined> {
  const [row] = await db.select({ projectId: pipelines.projectId }).from(pipelines)
    .where(eq(pipelines.id, pipelineId)).limit(1);
  return row?.projectId;
}
