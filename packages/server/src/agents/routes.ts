import { randomUUID } from "node:crypto";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  agentManagerClaimSchema, agentManagerHeartbeatSchema, agentManagerRegisterSchema, agentManagerRunnerExitedSchema,
  createAgentPoolSchema, DEFAULT_RUNNER_LIMITS, MANAGER_ONLINE_MS, RUNNER_LEASE_TTL_SECONDS, setProjectAgentPoolSchema,
  updateAgentPoolSchema, z,
  type AgentManagerActiveRun, type AgentManagerInfo, type AgentManagerJobAssignment, type AgentPool, type CreatedAgentPoolEnrollment,
} from "@flowistry/core";
import { authOf, requirePermission } from "../auth/middleware.js";
import { AuthError } from "../auth/service.js";
import { hashToken } from "../auth/tokens.js";
import type { Db } from "../db/client.js";
import { isUniqueViolation } from "../db/errors.js";
import {
  agentManagers, agentPools, pipelineRuns, pipelines, projects,
  type AgentManagerRow, type AgentPoolRow,
} from "../db/schema/index.js";
import { resolveOrganization, resolveProduct, resolveProject, toProject } from "../orgs/service.js";
import {
  activeRunsForManager, extractBearer, findManagerByToken, generateEnrollmentToken, generateManagerToken,
  graphRequiresDind, interruptRun, poolInfo, toEffectiveManagerStatus, toManagerInfo,
} from "./service.js";

const poolsBase = "/api/agent-pools";
const managersBase = "/api/agent-managers";

declare module "fastify" {
  interface FastifyRequest {
    manager?: AgentManagerRow;
  }
}

export async function authenticateManager(db: Db, request: FastifyRequest): Promise<void> {
  const token = extractBearer(request.headers.authorization);
  if (token === undefined) throw new AuthError(401, "Agent manager credential required.");
  const row = await findManagerByToken(db, token);
  if (row === undefined) throw new AuthError(401, "Agent manager credential is invalid or revoked.");
  request.manager = row;
}

function requireManager(request: FastifyRequest): AgentManagerRow {
  if (!request.manager) throw new AuthError(401, "Agent manager credential required.");
  return request.manager;
}

export function registerAgentRoutes(app: FastifyInstance, db: Db): void {
  const read = { preHandler: requirePermission("settings:read") };
  const write = { preHandler: requirePermission("settings:write") };

  const managerInfoWithPool = async (row: AgentManagerRow): Promise<AgentManagerInfo> => {
    const [pool] = await db.select({ name: agentPools.name }).from(agentPools).where(eq(agentPools.id, row.poolId));
    const activeRuns = await activeRunsForManager(db, row.id);
    return toManagerInfo(row, pool?.name, activeRuns);
  };

  // ---------- Pools (settings UI) ----------

  app.get(poolsBase, read, async (): Promise<{ items: AgentPool[] }> => {
    const rows = await db.select().from(agentPools).orderBy(asc(agentPools.name), asc(agentPools.id));
    return { items: await Promise.all(rows.map(row => poolInfo(db, row))) };
  });

  app.post(poolsBase, write, async (req, reply): Promise<CreatedAgentPoolEnrollment> => {
    const input = createAgentPoolSchema.parse(req.body);
    const token = generateEnrollmentToken();
    try {
      const [row] = await db.insert(agentPools).values({
        name: input.name, description: input.description ?? "", enrollmentTokenHash: token.hash,
      }).returning();
      if (row === undefined) throw new AuthError(500, "Could not create the Agent Pool.");
      reply.code(201);
      return { pool: await poolInfo(db, row), enrollmentToken: token.raw };
    } catch (err) {
      if (isUniqueViolation(err)) throw new AuthError(409, "An Agent Pool with that name already exists.");
      throw err;
    }
  });

  app.patch(`${poolsBase}/:poolId`, write, async (req): Promise<AgentPool> => {
    const { poolId } = z.object({ poolId: z.uuid() }).parse(req.params);
    const input = updateAgentPoolSchema.parse(req.body);
    try {
      const [row] = await db.update(agentPools).set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        updatedAt: new Date().toISOString(),
      }).where(eq(agentPools.id, poolId)).returning();
      if (row === undefined) throw new AuthError(404, "Agent Pool not found.");
      return await poolInfo(db, row);
    } catch (err) {
      if (isUniqueViolation(err)) throw new AuthError(409, "An Agent Pool with that name already exists.");
      throw err;
    }
  });

  app.delete(`${poolsBase}/:poolId`, write, async (req): Promise<{ status: "ok" }> => {
    const { poolId } = z.object({ poolId: z.uuid() }).parse(req.params);
    const [row] = await db.select().from(agentPools).where(eq(agentPools.id, poolId)).limit(1);
    if (row === undefined) throw new AuthError(404, "Agent Pool not found.");
    const [assigned] = await db.select({ id: projects.id }).from(projects).where(eq(projects.agentPoolId, poolId)).limit(1);
    if (assigned !== undefined) throw new AuthError(409, "This pool still has projects assigned. Reassign them first.");
    const [manager] = await db.select({ id: agentManagers.id }).from(agentManagers).where(eq(agentManagers.poolId, poolId)).limit(1);
    if (manager !== undefined) throw new AuthError(409, "This pool still has registered Agent Managers. Revoke or remove them first.");
    await db.delete(agentPools).where(eq(agentPools.id, poolId));
    return { status: "ok" };
  });

  app.post(`${poolsBase}/:poolId/enrollment-token`, write, async (req): Promise<CreatedAgentPoolEnrollment> => {
    const { poolId } = z.object({ poolId: z.uuid() }).parse(req.params);
    const token = generateEnrollmentToken();
    const [row] = await db.update(agentPools).set({
      enrollmentTokenHash: token.hash, updatedAt: new Date().toISOString(),
    }).where(eq(agentPools.id, poolId)).returning();
    if (row === undefined) throw new AuthError(404, "Agent Pool not found.");
    return { pool: await poolInfo(db, row), enrollmentToken: token.raw };
  });

  app.get(`${poolsBase}/managers`, read, async (): Promise<{ items: AgentManagerInfo[] }> => {
    const rows = await db.select({ manager: agentManagers, poolName: agentPools.name })
      .from(agentManagers).innerJoin(agentPools, eq(agentPools.id, agentManagers.poolId))
      .orderBy(asc(agentPools.name), asc(agentManagers.name));
    return {
      items: await Promise.all(rows.map(async row => toManagerInfo(
        row.manager, row.poolName, await activeRunsForManager(db, row.manager.id),
      ))),
    };
  });

  app.get(`${poolsBase}/:poolId/managers`, read, async (req): Promise<{ items: AgentManagerInfo[] }> => {
    const { poolId } = z.object({ poolId: z.uuid() }).parse(req.params);
    const [pool] = await db.select().from(agentPools).where(eq(agentPools.id, poolId)).limit(1);
    if (pool === undefined) throw new AuthError(404, "Agent Pool not found.");
    const rows = await db.select().from(agentManagers).where(eq(agentManagers.poolId, poolId)).orderBy(asc(agentManagers.name));
    return {
      items: await Promise.all(rows.map(async row => toManagerInfo(
        row, pool.name, await activeRunsForManager(db, row.id),
      ))),
    };
  });

  app.post(`${managersBase}/:managerId/drain`, write, async (req): Promise<AgentManagerInfo> => {
    const { managerId } = z.object({ managerId: z.uuid() }).parse(req.params);
    const { draining } = z.object({ draining: z.boolean() }).parse(req.body);
    const [existing] = await db.select().from(agentManagers).where(eq(agentManagers.id, managerId)).limit(1);
    if (existing === undefined) throw new AuthError(404, "Agent Manager not found.");
    const seen = existing.lastSeenAt === null ? 0 : new Date(existing.lastSeenAt).getTime();
    const status = draining ? "draining" : seen > 0 && Date.now() - seen <= MANAGER_ONLINE_MS ? existing.status === "degraded" ? "degraded" : "healthy" : "offline";
    const [row] = await db.update(agentManagers).set({ draining, status })
      .where(eq(agentManagers.id, managerId)).returning();
    return managerInfoWithPool(row!);
  });

  app.post(`${managersBase}/:managerId/revoke`, write, async (req): Promise<AgentManagerInfo> => {
    const { managerId } = z.object({ managerId: z.uuid() }).parse(req.params);
    const [row] = await db.update(agentManagers).set({
      revokedAt: new Date().toISOString(), status: "offline", draining: false,
    }).where(eq(agentManagers.id, managerId)).returning();
    if (row === undefined) throw new AuthError(404, "Agent Manager not found.");
    return managerInfoWithPool(row);
  });

  app.delete(`${managersBase}/:managerId`, write, async (req): Promise<{ status: "ok" }> => {
    const { managerId } = z.object({ managerId: z.uuid() }).parse(req.params);
    const [active] = await db.select({ id: pipelineRuns.id }).from(pipelineRuns)
      .where(and(eq(pipelineRuns.claimedByManagerId, managerId), eq(pipelineRuns.status, "running"))).limit(1);
    if (active !== undefined) throw new AuthError(409, "This manager still has active runs. Drain or revoke it and wait for them to finish first.");
    const [deleted] = await db.delete(agentManagers).where(eq(agentManagers.id, managerId)).returning({ id: agentManagers.id });
    if (deleted === undefined) throw new AuthError(404, "Agent Manager not found.");
    return { status: "ok" };
  });

  // Project → pool assignment lives with the project's settings.
  app.put("/api/orgs/:org/projects/:project/agent-pool", { preHandler: requirePermission("project:write") }, async req => {
    const { org, project } = z.object({ org: z.string(), project: z.string() }).parse(req.params);
    const { agentPoolId } = setProjectAgentPoolSchema.parse(req.body);
    const orgRow = await resolveOrganization(db, org);
    const projectRow = await resolveProject(db, orgRow.id, project);
    if (agentPoolId !== null) {
      const [pool] = await db.select({ id: agentPools.id }).from(agentPools).where(eq(agentPools.id, agentPoolId)).limit(1);
      if (pool === undefined) throw new AuthError(404, "Agent Pool not found.");
    }
    const [updated] = await db.transaction(async tx => {
      const [row] = await tx.update(projects).set({
        agentPoolId, updatedAt: new Date(),
      }).where(eq(projects.id, projectRow.id)).returning();
      if (row === undefined) throw new AuthError(404, "Project not found.");
      // Still-queued runs follow their project when its pool changes; active jobs stay put.
      await tx.execute(sql`UPDATE pipeline_runs SET pool_id = ${agentPoolId}
        WHERE status = 'queued' AND pipeline_id IN (SELECT id FROM pipelines WHERE project_id = ${projectRow.id})`);
      return [row];
    });
    if (updated === undefined) throw new AuthError(404, "Project not found.");
    const productRow = await resolveProduct(db, orgRow.id, updated.productId);
    return toProject(updated, productRow);
  });

  // ---------- Manager enrollment & control channel (outbound HTTP polling) ----------

  app.post("/api/agents/register", async (req): Promise<{ manager: AgentManagerInfo; managerToken: string }> => {
    const input = agentManagerRegisterSchema.parse(req.body);
    const pool = await findPool(db, input.pool);
    if (pool === undefined) throw new AuthError(404, "Agent Pool not found.");
    if (pool.enrollmentTokenHash === null) throw new AuthError(400, "This Agent Pool has no enrollment token. Generate one in Flowistry settings.");
    if (pool.enrollmentTokenHash !== hashToken(input.enrollmentToken))
      throw new AuthError(401, "Agent enrollment token is invalid.");
    const token = generateManagerToken();
    const now = new Date().toISOString();
    const fields = {
      poolId: pool.id,
      name: input.name,
      tokenHash: token.hash,
      version: input.version ?? null,
      status: "healthy",
      draining: false,
      lastSeenAt: now,
      maxRunners: input.maxRunners ?? 1,
      minIdleRunners: input.minIdleRunners ?? 0,
      capabilities: input.capabilities ?? [],
      runnerImage: input.runnerImage ?? null,
      runnerImageDigest: input.runnerImageDigest ?? null,
      resources: input.resources ?? {},
      revokedAt: null,
    };
    const [existing] = await db.select().from(agentManagers)
      .where(and(eq(agentManagers.poolId, pool.id), eq(agentManagers.name, input.name))).limit(1);
    let row: AgentManagerRow | undefined;
    if (existing !== undefined) {
      [row] = await db.update(agentManagers).set(fields).where(eq(agentManagers.id, existing.id)).returning();
    } else {
      [row] = await db.insert(agentManagers).values(fields).returning();
    }
    if (row === undefined) throw new AuthError(500, "Could not register the Agent Manager.");
    return { manager: await managerInfoWithPool(row), managerToken: token.raw };
  });

  app.post("/api/agents/managers/heartbeat", async (req): Promise<{ ok: true; status: string; draining: boolean; manager: AgentManagerInfo }> => {
    const manager = requireManager(req);
    const input = agentManagerHeartbeatSchema.parse(req.body ?? {});
    const now = new Date().toISOString();
    const status = manager.draining ? "draining" : (input.status ?? manager.status ?? "healthy");
    const [row] = await db.update(agentManagers).set({
      lastSeenAt: now,
      status,
      ...(input.version !== undefined ? { version: input.version } : {}),
      ...(input.maxRunners !== undefined ? { maxRunners: input.maxRunners } : {}),
      ...(input.minIdleRunners !== undefined ? { minIdleRunners: input.minIdleRunners } : {}),
      ...(input.readyRunners !== undefined ? { readyRunners: input.readyRunners } : {}),
      ...(input.busyRunners !== undefined ? { busyRunners: input.busyRunners } : {}),
      ...(input.startingRunners !== undefined ? { startingRunners: input.startingRunners } : {}),
      ...(input.capabilities !== undefined ? { capabilities: input.capabilities } : {}),
      ...(input.runnerImage !== undefined ? { runnerImage: input.runnerImage } : {}),
      ...(input.runnerImageDigest !== undefined ? { runnerImageDigest: input.runnerImageDigest } : {}),
      ...(input.optionalProfiles !== undefined ? { optionalProfiles: input.optionalProfiles } : {}),
      ...(input.resources !== undefined ? { resources: input.resources } : {}),
      ...(input.runners !== undefined ? { runners: input.runners } : {}),
    }).where(eq(agentManagers.id, manager.id)).returning();
    if (row === undefined) throw new AuthError(404, "Agent Manager not found.");
    return {
      ok: true,
      status: toEffectiveManagerStatus(row),
      draining: row.draining,
      manager: toManagerInfo(row),
    };
  });

  app.post("/api/agents/managers/jobs/claim", async (req): Promise<{ assignment: AgentManagerJobAssignment | null }> => {
    const manager = requireManager(req);
    const input = agentManagerClaimSchema.parse(req.body ?? {});
    if (manager.draining) return { assignment: null };
    const dindCapable = manager.capabilities.includes("dind");
    const assignment = await db.transaction(async tx => {
      const result = await tx.execute(sql`
        SELECT r.id, r.number, r.graph, p.id AS pipeline_id, p.project_id
        FROM pipeline_runs r
        JOIN pipelines p ON p.id = r.pipeline_id
        WHERE r.status = 'queued' AND r.pool_id = ${manager.poolId}
        ORDER BY r.created_at, r.id
        LIMIT 20
        FOR UPDATE OF r SKIP LOCKED`);
      const rows = result.rows as {
        id: string; number: number; graph: unknown; pipeline_id: string; project_id: string;
      }[];
      for (const candidate of rows) {
        const requiresDind = graphRequiresDind(candidate.graph);
        if (requiresDind && !dindCapable) continue;
        const now = new Date();
        const leaseToken = randomUUID();
        const leaseExpiresAt = new Date(now.getTime() + RUNNER_LEASE_TTL_SECONDS * 1000).toISOString();
        const updated = await tx.update(pipelineRuns).set({
          status: "running",
          startedAt: now.toISOString(),
          heartbeatAt: now.toISOString(),
          currentNode: null,
          results: [],
          error: null,
          poolId: manager.poolId,
          claimedByManagerId: manager.id,
          runnerId: input.runnerId,
          runnerImageDigest: manager.runnerImageDigest,
          leaseToken,
          leaseExpiresAt,
          lastEventSeq: 0,
          cancelRequestedAt: null,
          workspace: null,
          runnerLog: "",
        }).where(and(eq(pipelineRuns.id, candidate.id), eq(pipelineRuns.status, "queued"))).returning({ id: pipelineRuns.id });
        if (updated.length === 0) continue;
        const job: AgentManagerJobAssignment = {
          runId: candidate.id,
          projectId: candidate.project_id,
          pipelineId: candidate.pipeline_id,
          runNumber: candidate.number,
          leaseToken,
          leaseTtlSeconds: RUNNER_LEASE_TTL_SECONDS,
          requiresDind,
          limits: DEFAULT_RUNNER_LIMITS,
          runnerImageDigest: manager.runnerImageDigest,
        };
        return job;
      }
      return null;
    });
    return { assignment };
  });

  app.get("/api/agents/managers/jobs", async (req): Promise<{ jobs: AgentManagerActiveRun[] }> => {
    const manager = requireManager(req);
    return { jobs: await activeRunsForManager(db, manager.id) };
  });

  app.post("/api/agents/managers/runner-exited", async (req): Promise<{ ok: true; interrupted: boolean }> => {
    const manager = requireManager(req);
    const input = agentManagerRunnerExitedSchema.parse(req.body ?? {});
    if (input.runId === undefined || input.runId === null) return { ok: true, interrupted: false };
    const interrupted = await interruptRun(db, {
      runId: input.runId, managerId: manager.id, runnerId: input.runnerId,
      message: "Interrupted — the runner exited before finishing.",
    });
    return { ok: true, interrupted };
  });
}

async function findPool(db: Db, ref: string): Promise<AgentPoolRow | undefined> {
  const text = ref.trim();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text);
  if (uuid) {
    const [row] = await db.select().from(agentPools).where(eq(agentPools.id, text)).limit(1);
    if (row !== undefined) return row;
  }
  const [row] = await db.select().from(agentPools).where(eq(agentPools.name, text)).limit(1);
  return row;
}
