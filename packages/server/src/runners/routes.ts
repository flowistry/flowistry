import { finishReviewChecks } from "../reviews/service.js";
import { createHash, randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { access } from "node:fs/promises";
import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  assembleMemoryBundle, chatCompletionReply, chatMessages, DEFAULT_AGENT_MESSAGE_LIMIT, DEFAULT_LLM_TIMEOUT_MS, DEFAULT_RUNNER_LIMITS, MAX_LLM_TIMEOUT_SECONDS,
  createTicketSchema, grants, isValidBranchName, memoryRequirementSchema, migrateGraph, reasoningEfforts, REPOSITORY_DEFAULT_USERNAMES, RUNNER_LEASE_TTL_SECONDS,
  runnerArtifactSchema, runnerEventBatchSchema, runnerFinishSchema, runnerHeartbeatSchema, runnerMetricsBatchSchema,
  reviewRequest, runnerRunRefPrefix, runnerUpstreamPushRequestSchema, ticketCommentBodySchema, ticketEditFields, ticketLabelsSchema, tokenUsageSchema, z,
  type ChatContent, type ChatContentPart, type ChatMessage, type MemoryBundle, type NodeResult, type RepositoryProvider, type RunnerFinishResponse,
  type RunnerHeartbeatResponse, type RunnerMergeBranch, type RunnerRepositoryDescriptor, type RunnerUpstreamPushResponse, type RunSnapshot,
  type TicketComment, type TicketEditField, type WorkspaceSummary,
} from "@flowistry/core";
import { AuthError, getAuthContext } from "../auth/service.js";
import { appliesTo, artifactKey, fieldKey, fieldPatch, type FieldDefinition, type FieldSnapshot } from "@flowistry/core";
import { changeFields, readSettings, visibleFields } from "../tickets/fields.js";
import { getArtifact, listArtifacts, publishArtifact } from "../tickets/artifacts.js";
import { submitApproval } from "../tickets/approvals.js";
import { ticketActionChange } from "@flowistry/core";
import { runReviewOperation } from "../reviews/routes.js";
import { repositoryBranches, ticketBranches, ticketActions } from "../db/schema/index.js";
import { changeTicketAction, listActions } from "../tickets/actions.js";
import { createTicket } from "../tickets/create.js";
import { childResults, startChildren } from "./children.js";
import type { Db } from "../db/client.js";
import {
  agentManagers, boards, memoryEntries, pipelineRuns, pipelines, projects, repositories,
  runArtifacts, runMetricSamples, ticketComments, ticketStatuses, ticketTypes, tickets,
  type TicketCommentRow,
} from "../db/schema/index.js";
import { emit } from "../events/repository.js";
import type { LlmProviders } from "../settings/llm-providers.js";
import { providerModelFetch } from "../settings/model-transport.js";
import { recordedModelFetch } from "./model-requests.js";
import { modelContent, parseImageContent, textContent } from "./model-content.js";
import type { SecretCipher } from "../secrets/crypto.js";
import { resolveSecretValue } from "../secrets/service.js";
import { ensureDefaultBoard, resolveBoard } from "../tickets/boards.js";
import { boardVocabulary } from "../tickets/vocabulary.js";
import { onTicketEvent } from "../pipelines/dispatch.js";
import { prunePipelineRuns } from "../pipelines/retention.js";
import { graphRequiresDind } from "../agents/service.js";
import { listPipelineToolDefinitions } from "../pipelines/tool-presets.js";
import { syncRepository } from "../repositories/service.js";
import {
  ensureRepositoryPushHook, GitSyncError, mirrorBranchCommit, pushMirrorBranchToRemote, repositoryMirrorPath,
  type GitAuth,
} from "../repositories/cache.js";
import { runGitHttpBackend, type GitHttpBackendResult } from "./git-http.js";


/** Ticket shape returned by the job-scoped ticket endpoint (same as the runtime's contract). */
interface TicketDetails extends FieldSnapshot {
  id: string; boardId: string; number: number; title: string; description: string; statusId: string; typeId: string;
  labels: string[]; createdBy: string; createdAt: string; updatedAt: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOG_LIMIT = 128 * 1024;
const INTERRUPTED = "Interrupted — the worker stopped before this run finished.";

interface RunContext {
  run: typeof pipelineRuns.$inferSelect;
  pipeline: typeof pipelines.$inferSelect;
  project: typeof projects.$inferSelect;
  leaseToken: string;
}

export const runnerJobsBase = "/api/runners/jobs/:runId";

declare module "fastify" {
  interface FastifyRequest {
    runnerJob?: RunContext;
  }
}

export async function authenticateRunner(db: Db, request: FastifyRequest): Promise<void> {
  const { runId } = request.params as { runId: string };
  request.runnerJob = await authenticateRun(db, request.headers.authorization, runId, {
    allowFinished: request.routeOptions.url === `${runnerJobsBase}/finish`,
  });
}

function requireRun(request: FastifyRequest): RunContext {
  if (!request.runnerJob) throw new AuthError(401, "Runner lease token required.");
  return request.runnerJob;
}

function tokenOf(header: string | undefined): string {
  if (header === undefined || !header.startsWith("Bearer ")) throw new AuthError(401, "Runner lease token required.");
  const token = header.slice("Bearer ".length).trim();
  if (token === "") throw new AuthError(401, "Runner lease token required.");
  return token;
}

/**
 * Validates the job lease token, running status, lease freshness and manager binding on every
 * job-scoped call. The server derives the project exclusively from run -> pipeline -> project.
 */
async function authenticateRun(db: Db, header: string | undefined, runId: string, options?: { allowFinished?: boolean }): Promise<RunContext> {
  const token = tokenOf(header);
  if (!UUID_RE.test(runId)) throw new AuthError(400, "Invalid run id.");
  const [row] = await db.select({ run: pipelineRuns, pipeline: pipelines, project: projects })
    .from(pipelineRuns)
    .innerJoin(pipelines, eq(pipelines.id, pipelineRuns.pipelineId))
    .innerJoin(projects, eq(projects.id, pipelines.projectId))
    .where(eq(pipelineRuns.id, runId)).limit(1);
  if (row === undefined) throw new AuthError(404, "Run not found.");
  if (row.run.leaseToken === null || row.run.leaseToken !== token) throw new AuthError(403, "Invalid job lease token.");
  if (row.run.claimedByManagerId !== null) {
    const [manager] = await db.select({ id: agentManagers.id, revokedAt: agentManagers.revokedAt })
      .from(agentManagers).where(eq(agentManagers.id, row.run.claimedByManagerId)).limit(1);
    if (manager === undefined || manager.revokedAt !== null) throw new AuthError(403, "The Agent Manager is no longer authorized.");
  }
  const terminal = row.run.status !== "queued" && row.run.status !== "running";
  if (terminal && options?.allowFinished === true) return { ...row, leaseToken: token };
  if (row.run.status !== "running") throw new AuthError(410, `Run is ${row.run.status}, not running.`);
  if (row.run.leaseExpiresAt === null || new Date(row.run.leaseExpiresAt).getTime() <= Date.now())
    throw new AuthError(410, "Job lease expired.");
  return { ...row, leaseToken: token };
}

function parseTicketRef(ref: string): { id?: string; number?: number } | undefined {
  const text = ref.trim();
  if (UUID_RE.test(text)) return { id: text };
  const digits = text.replace(/^#/, "");
  return /^\d{1,9}$/.test(digits) ? { number: Number(digits) } : undefined;
}

async function findTicket(db: Db, projectId: string, ref: string, what: string): Promise<TicketDetails> {
  const parsed = parseTicketRef(ref);
  if (parsed === undefined) throw new AuthError(400, `${what}: “${ref}” is not a ticket ID or number.`);
  const [row] = await db.select().from(tickets).where(and(
    eq(tickets.projectId, projectId),
    parsed.id !== undefined ? eq(tickets.id, parsed.id) : eq(tickets.number, parsed.number!),
  )).limit(1);
  if (row === undefined) {
    throw new AuthError(404, `${what}: no ticket ${parsed.id !== undefined ? `with ID ${ref}` : `#${parsed.number}`} in this project.`);
  }
  return {
    id: row.id,
    boardId: row.boardId,
    fields: visibleFields(await readSettings(db, projectId), row),
    fieldRevision: row.fieldRevision,
    number: row.number,
    title: row.title,
    description: row.description,
    statusId: row.statusId,
    typeId: row.typeId,
    labels: row.labels,
    createdBy: row.createdBy,
    createdAt: new Date(row.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(row.updatedAt).toISOString().slice(0, 10),
  };
}

function toTicketComment(row: TicketCommentRow): TicketComment {
  return {
    id: row.id,
    ticketId: row.ticketId,
    body: row.body,
    authorType: row.authorType,
    authorId: row.authorId,
    authorName: row.authorName,
    pipelineId: row.pipelineId,
    runId: row.runId,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}

/**
 * Turns provider failures into API errors the runner can surface verbatim, instead of a bare
 * Error that Fastify would mask as a generic 500 "internal error".
 */
function llmAgentError(err: unknown): Error {
  const message = err instanceof Error && err.message.trim() !== "" ? err.message : "LLM request failed.";
  return new AuthError(/timed out/i.test(message) ? 504 : 502, message);
}

const chatMessageSchema = z.object({
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.string().max(2_000_000),
  reasoning_content: z.string().max(2_000_000).optional(),
  tool_call_id: z.string().max(200).optional(),
  tool_calls: z.array(z.object({
    id: z.string().max(200),
    type: z.literal("function"),
    function: z.object({ name: z.string().max(200), arguments: z.string().max(2_000_000) }),
  })).max(100).optional(),
});

const llmResponseFormatSchema = z.union([
  z.literal("json"),
  z.object({
    type: z.literal("json_schema"),
    name: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
    strict: z.boolean().default(true),
    schema: z.record(z.string(), z.unknown()),
  }),
]);

const llmCompleteSchema = z.object({
  llmNodeId: z.string().min(1).max(80).optional(),
  prompt: z.string().max(2_000_000),
  providerId: z.uuid().optional(),
  conversationId: z.uuid().optional(),
  model: z.string().max(100).optional(),
  systemPrompt: z.string().max(200_000).optional(),
  temperature: z.number().min(0).max(2).optional(),
  reasoningEffort: z.enum(reasoningEfforts).optional(),
  timeoutMs: z.number().int().min(100).max(MAX_LLM_TIMEOUT_SECONDS * 1_000).optional(),
  responseFormat: llmResponseFormatSchema.optional(),
});

const llmChatSchema = z.object({
  messages: z.array(chatMessageSchema).min(1),
  agentNodeId: z.string().min(1).max(80).optional(),
  tools: z.array(z.unknown()).max(100).optional(),
  responseFormat: llmResponseFormatSchema.optional(),
  providerId: z.uuid().optional(),
  conversationId: z.uuid().optional(),
  model: z.string().max(100).optional(),
  temperature: z.number().min(0).max(2).optional(),
  reasoningEffort: z.enum(reasoningEfforts).optional(),
  timeoutMs: z.number().int().min(100).max(MAX_LLM_TIMEOUT_SECONDS * 1_000).optional(),
});

export function registerRunnerRoutes(app: FastifyInstance, db: Db, cipher: SecretCipher, cacheDir: string, llmProviders: LlmProviders): void {
  const base = runnerJobsBase;
  app.post(base + "/reviews", async req => {
    const { run, pipeline, project } = requireRun(req);
    if (run.cancelRequestedAt) throw new AuthError(409, "Cancellation pending.");
    const { operation } = reviewRequest.parse(req.body);
    if (!run.graph.nodes.some(node => node.kind === "review." + operation))
      throw new AuthError(403, "Operation is not configured in this run.");
    const actor = await getAuthContext(db, run.requestedBy);
    const readOnly = ["get", "branches", "checkout", "diff"].includes(operation);
    if (actor.user.status !== "active" || !grants(actor.permissions, "repo:read") ||
        (!readOnly && !grants(actor.permissions, "repo:write"))) throw new AuthError(403, "Repository permission required.");
    return runReviewOperation({ db, cipher, cacheDir, projectId: project.id, author: pipeline.name,
      authorId: run.requestedBy, job: { id: run.id, pipelineId: pipeline.id, ticketId: run.ticketId,
        event: run.sourceEvent, values: run.values } }, req.body);
  });

  // Git smart HTTP sends pack/negotiation bodies with dedicated content types; keep them raw.
  app.addContentTypeParser(/^application\/x-git-[a-z-]+-request$/, { parseAs: "buffer" }, (_request, body, done) => {
    done(null, Buffer.isBuffer(body) ? body : Buffer.from(typeof body === "string" ? body : ""));
  });

  const gitReply = (reply: FastifyReply, result: GitHttpBackendResult) => {
    reply.code(result.statusCode);
    for (const [name, value] of Object.entries(result.headers)) reply.header(name, value);
    return reply.send(result.stream);
  };

  const rawQueryString = (url: string): string => {
    const index = url.indexOf("?");
    return index === -1 ? "" : url.slice(index + 1);
  };

  // Git compresses long ls-refs requests, especially for ticket snapshots.
  const requestBody = (req: FastifyRequest): Buffer => {
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const encoding = req.headers["content-encoding"];
    if (!encoding || encoding === "identity") return bytes;
    if (encoding !== "gzip") throw new AuthError(415, "Unsupported Git request encoding.");
    try { return gunzipSync(bytes, { maxOutputLength: 72 * 1024 * 1024 }); }
    catch { throw new AuthError(400, "Invalid or oversized compressed Git request."); }
  };

  const repositoryInProject = async (projectId: string, rawId: string) => {
    const repositoryId = z.string().uuid().parse(rawId);
    const [repo] = await db.select().from(repositories).where(and(
      eq(repositories.id, repositoryId), eq(repositories.projectId, projectId),
    )).limit(1);
    if (repo === undefined) throw new AuthError(404, "Repository not found in this project.");
    return repo;
  };

  const requireMirror = async (repo: typeof repositories.$inferSelect) => {
    const mirror = repositoryMirrorPath(cacheDir, repo.id);
    try {
      await access(mirror);
    } catch {
      throw new AuthError(409, `The local cache for repository “${repo.name}” is missing. Run Sync now in Project → Repos.`);
    }
    return mirror;
  };

  const resolveRepositoryAuth = async (
    project: { orgId: string; id: string },
    repo: typeof repositories.$inferSelect,
  ): Promise<GitAuth | null> => {
    if (repo.secretId === null) return null;
    const secret = await resolveSecretValue(db, cipher, {
      orgId: project.orgId, projectId: project.id, secretId: repo.secretId,
    });
    const provider = repo.provider as RepositoryProvider;
    const username = repo.authUsername?.trim() || REPOSITORY_DEFAULT_USERNAMES[provider] || "git";
    return { username, password: secret.value };
  };

  app.get(`${base}/snapshot`, async (req): Promise<RunSnapshot> => {
    const ctx = requireRun(req);
    const defaultBoard = await ensureDefaultBoard(db, ctx.project.id);
    const graph = migrateGraph(ctx.run.graph);
    const pipelineToolIds = [...new Set(graph.nodes.flatMap(node => node.pipelineTools ?? []))];
    const pipelineTools = pipelineToolIds.length === 0 ? []
      : await listPipelineToolDefinitions(db, ctx.project.id, { ids: pipelineToolIds });
    return {
      runId: ctx.run.id,
      projectId: ctx.project.id,
      pipelineId: ctx.pipeline.id,
      runNumber: ctx.run.number,
      graph,
      input: ctx.run.input,
      values: ctx.run.values,
      inputNodeId: ctx.run.inputNodeId,
      sourceEvent: ctx.run.sourceEvent,
      ticketId: ctx.run.ticketId,
      action: ctx.run.actionId && ctx.run.ticketId
        ? { ticketId: ctx.run.ticketId, key: ctx.run.actionKey ?? "" }
        : null,
      project: { id: ctx.project.id, orgId: ctx.project.orgId, name: ctx.project.name, slug: ctx.project.slug },
      defaultBoardId: defaultBoard.id,
      requiresDind: graphRequiresDind(graph),
      limits: DEFAULT_RUNNER_LIMITS,
      failureMarker: INTERRUPTED,
      pipelineTools,
    };
  });

  app.get(`${base}/repository`, async (req): Promise<RunnerRepositoryDescriptor> => {
    const ctx = requireRun(req);
    const query = z.object({
      repository: z.string().max(200).optional(),
      sourceBranch: z.string().trim().optional(),
    }).parse(req.query ?? {});
    if (query.sourceBranch && !isValidBranchName(query.sourceBranch)) {
      throw new AuthError(400, `Source branch “${query.sourceBranch.slice(0, 256)}” is not a valid branch name.`);
    }
    const rows = await db.select().from(repositories).where(eq(repositories.projectId, ctx.project.id))
      .orderBy(asc(repositories.name), asc(repositories.id));
    if (rows.length === 0) throw new AuthError(404, "No repositories are connected to this project.");
    let repo = rows[0]!;
    if (query.repository !== undefined && query.repository.trim() !== "") {
      const ref = query.repository.trim();
      const found = (UUID_RE.test(ref) ? rows.find(row => row.id === ref) : undefined)
        ?? rows.find(row => row.name.toLowerCase() === ref.toLowerCase());
      if (found === undefined) throw new AuthError(404, `No repository named “${ref}” is connected to this project.`);
      repo = found;
    }
    await requireMirror(repo);
    const branch = query.sourceBranch || repo.defaultBranch;
    let baseSha: string;
    try {
      baseSha = await mirrorBranchCommit(cacheDir, repo.id, branch);
    } catch (err) {
      if (err instanceof GitSyncError) throw new AuthError(409, err.message);
      throw err;
    }
    return {
      id: repo.id,
      name: repo.name,
      provider: repo.provider,
      defaultBranch: repo.defaultBranch,
      branch,
      baseSha,
      branchSha: baseSha,
    };
  });

  // ---------- Lease-scoped Git smart HTTP over the local bare mirror ----------

  app.get(`${base}/git/:repositoryId/info/refs`, async (req, reply) => {
    const params = req.params as { runId: string; repositoryId: string };
    const ctx = requireRun(req);
    const query = z.object({ service: z.enum(["git-upload-pack", "git-receive-pack"]) }).parse(req.query ?? {});
    const repo = await repositoryInProject(ctx.project.id, params.repositoryId);
    if (query.service === "git-receive-pack") await ensureRepositoryPushHook(cacheDir, repo.id);
    await requireMirror(repo);
    const result = await runGitHttpBackend({
      cacheDir,
      repositoryId: repo.id,
      suffix: "/info/refs",
      method: "GET",
      queryString: rawQueryString(req.url),
      contentType: typeof req.headers["content-type"] === "string" ? req.headers["content-type"] : "",
      body: Buffer.alloc(0),
      ...(typeof req.headers["git-protocol"] === "string" ? { gitProtocol: req.headers["git-protocol"] } : {}),
      ...(query.service === "git-receive-pack" ? { pushPrefix: runnerRunRefPrefix(ctx.run.id) } : {}),
      clientIp: req.ip,
    });
    return gitReply(reply, result);
  });

  app.post(`${base}/git/:repositoryId/git-upload-pack`, async (req, reply) => {
    const params = req.params as { runId: string; repositoryId: string };
    const ctx = requireRun(req);
    const repo = await repositoryInProject(ctx.project.id, params.repositoryId);
    await requireMirror(repo);
    const result = await runGitHttpBackend({
      cacheDir,
      repositoryId: repo.id,
      suffix: "/git-upload-pack",
      method: "POST",
      queryString: rawQueryString(req.url),
      contentType: typeof req.headers["content-type"] === "string" ? req.headers["content-type"] : "",
      body: requestBody(req),
      ...(typeof req.headers["git-protocol"] === "string" ? { gitProtocol: req.headers["git-protocol"] } : {}),
      clientIp: req.ip,
    });
    return gitReply(reply, result);
  });

  app.post(`${base}/git/:repositoryId/git-receive-pack`, async (req, reply) => {
    const params = req.params as { runId: string; repositoryId: string };
    const ctx = requireRun(req);
    const repo = await repositoryInProject(ctx.project.id, params.repositoryId);
    await ensureRepositoryPushHook(cacheDir, repo.id);
    const result = await runGitHttpBackend({
      cacheDir,
      repositoryId: repo.id,
      suffix: "/git-receive-pack",
      method: "POST",
      queryString: rawQueryString(req.url),
      contentType: typeof req.headers["content-type"] === "string" ? req.headers["content-type"] : "",
      body: requestBody(req),
      pushPrefix: runnerRunRefPrefix(ctx.run.id),
      ...(typeof req.headers["git-protocol"] === "string" ? { gitProtocol: req.headers["git-protocol"] } : {}),
      clientIp: req.ip,
    });
    return gitReply(reply, result);
  });

  // Refresh through the normal serialized sync. Only the server sees the upstream credential.
  app.post(`${base}/repositories/:repositoryId/merge-refresh`, async (req): Promise<RunnerMergeBranch[]> => {
    const params = req.params as { runId: string; repositoryId: string };
    const ctx = requireRun(req);
    const repo = await repositoryInProject(ctx.project.id, params.repositoryId);
    const result = await syncRepository(db, cipher, cacheDir, {
      orgId: ctx.project.orgId, projectId: ctx.project.id,
    }, repo.id);
    return result.repository.branches.map(branch => ({
      name: branch.name,
      error: branch.syncStatus === "synced" ? null : branch.syncError ?? result.error ?? "Branch sync failed.",
    }));
  });

  app.post(`${base}/repositories/:repositoryId/push-upstream`, async (req): Promise<RunnerUpstreamPushResponse> => {
    const params = req.params as { runId: string; repositoryId: string };
    const ctx = requireRun(req);
    const repo = await repositoryInProject(ctx.project.id, params.repositoryId);
    const input = runnerUpstreamPushRequestSchema.parse(req.body ?? {});
    const prefix = runnerRunRefPrefix(ctx.run.id);
    if (!input.ref.startsWith(prefix)) {
      throw new AuthError(403, "Only cache branches pushed by this run can be pushed upstream.");
    }
    if (!isValidBranchName(input.branch)) {
      throw new AuthError(400, `“${input.branch}” is not a valid upstream branch name.`);
    }
    const [protectedBranch] = await db.select({ id: ticketBranches.id }).from(ticketBranches)
      .where(and(eq(ticketBranches.repositoryId, repo.id), eq(ticketBranches.target, input.branch), eq(ticketBranches.merged, false))).limit(1);
    const [required] = await db.select({ id: repositoryBranches.id }).from(repositoryBranches)
      .where(and(eq(repositoryBranches.repositoryId, repo.id), eq(repositoryBranches.name, input.branch),
        eq(repositoryBranches.requireReview, true)));
    if (required || protectedBranch || ctx.run.sourceEvent?.startsWith("review.") || input.branch.startsWith("flowistry/tickets/"))
      throw new AuthError(409, "Publish ticket changes using an approved code review.");
    const auth = await resolveRepositoryAuth(ctx.project, repo);
    try {
      const pushed = await pushMirrorBranchToRemote({
        cacheDir,
        repositoryId: repo.id,
        url: repo.url,
        auth,
        localRef: input.ref,
        branch: input.branch,
      });
      return { ok: true, repository: repo.name, branch: input.branch, commitSha: pushed.commitSha };
    } catch (err) {
      if (err instanceof GitSyncError) throw new AuthError(502, err.message);
      throw err;
    }
  });

  app.post(`${base}/heartbeat`, async (req): Promise<RunnerHeartbeatResponse> => {
    const runId = (req.params as { runId: string }).runId;
    const ctx = requireRun(req);
    const input = runnerHeartbeatSchema.parse(req.body ?? {});
    const now = new Date();
    const leaseExpiresAt = new Date(now.getTime() + RUNNER_LEASE_TTL_SECONDS * 1000).toISOString();
    await db.update(pipelineRuns).set({
      heartbeatAt: now.toISOString(),
      leaseExpiresAt,
      ...(input.currentNode !== undefined ? { currentNode: input.currentNode } : {}),
    }).where(and(eq(pipelineRuns.id, runId), eq(pipelineRuns.status, "running")));
    return {
      ok: true,
      leaseExpiresAt,
      cancelRequested: ctx.run.cancelRequestedAt !== null,
      serverTime: now.toISOString(),
    };
  });

  app.post(`${base}/metrics`, async (req): Promise<{ ok: true; accepted: number }> => {
    const runId = (req.params as { runId: string }).runId;
    requireRun(req);
    const input = runnerMetricsBatchSchema.parse(req.body);
    const rows = input.samples.map(sample => ({
      id: sample.sampleId,
      runId,
      at: new Date(sample.at).toISOString(),
      memoryUsedBytes: sample.memoryUsedBytes,
      memoryLimitBytes: sample.memoryLimitBytes,
      workspaceBytes: sample.workspaceBytes,
      diskAvailableBytes: sample.diskAvailableBytes,
      diskTotalBytes: sample.diskTotalBytes,
    }));
    const inserted = await db.insert(runMetricSamples).values(rows)
      .onConflictDoNothing({ target: runMetricSamples.id }).returning({ id: runMetricSamples.id });
    return { ok: true, accepted: inserted.length };
  });

  app.post(`${base}/events`, async (req): Promise<{ ok: true; applied: number; lastSeq: number }> => {
    const runId = (req.params as { runId: string }).runId;
    requireRun(req);
    const input = runnerEventBatchSchema.parse(req.body);
    const events = [...input.events].sort((a, b) => a.seq - b.seq);
    for (const event of events) {
      if (event.runId !== runId) throw new AuthError(400, "Event belongs to another run.");
    }
    return db.transaction(async tx => {
      const [run] = await tx.select().from(pipelineRuns).where(eq(pipelineRuns.id, runId)).for("update");
      if (run === undefined || run.status !== "running") throw new AuthError(410, "Run is no longer active.");
      if (run.leaseToken === null || req.headers.authorization === undefined
        || run.leaseToken !== tokenOf(req.headers.authorization)) throw new AuthError(403, "Invalid job lease token.");
      if (run.leaseExpiresAt === null || new Date(run.leaseExpiresAt).getTime() <= Date.now())
        throw new AuthError(410, "Job lease expired.");
      let lastSeq = run.lastEventSeq;
      let results: NodeResult[] = run.results ?? [];
      let current: string | null = run.currentNode;
      let log = run.runnerLog ?? "";
      let imageDigest = run.runnerImageDigest;
      let applied = 0;
      for (const event of events) {
        if (event.seq <= lastSeq) continue;
        if (event.type === "run.started") {
          const digest = event.payload.imageDigest;
          if (typeof digest === "string" && digest.length > 0 && digest.length <= 300) imageDigest = digest;
        } else if (event.type === "node.started") {
          const nodeId = event.payload.nodeId;
          if (typeof nodeId === "string") current = nodeId;
        } else if (event.type === "node.finished") {
          const step = event.payload.step as Partial<NodeResult> | undefined;
          if (step === undefined || step === null || typeof step !== "object" || typeof step.nodeId !== "string"
            || typeof step.label !== "string" || step.outputs === undefined) {
            throw new AuthError(400, "node.finished event needs a step with nodeId, label and outputs.");
          }
          const complete = step as NodeResult;
          if (complete.usage !== undefined) complete.usage = tokenUsageSchema.parse(complete.usage);
          const index = results.findIndex(entry => entry.nodeId === complete.nodeId);
          if (index === -1) results = [...results, complete];
          else results = results.map((entry, i) => i === index ? complete : entry);
        } else if (event.type === "log.chunk") {
          const text = event.payload.text;
          if (typeof text === "string" && text !== "") {
            const next = log + text;
            log = next.length > LOG_LIMIT ? next.slice(-LOG_LIMIT) : next;
          }
        }
        lastSeq = event.seq;
        applied += 1;
      }
      const now = new Date().toISOString();
      await tx.update(pipelineRuns).set({
        lastEventSeq: lastSeq,
        results,
        currentNode: current,
        runnerLog: log,
        runnerImageDigest: imageDigest,
        heartbeatAt: now,
      }).where(eq(pipelineRuns.id, runId));
      return { ok: true, applied, lastSeq };
    });
  });

  app.post(`${base}/artifacts`, async (req): Promise<{ id: string; bytes: number; checksum: string; createdAt: string }> => {
    const runId = (req.params as { runId: string }).runId;
    const ctx = requireRun(req);
    const input = runnerArtifactSchema.parse(req.body);
    let bytes: Buffer;
    try { bytes = Buffer.from(input.data, "base64"); }
    catch { throw new AuthError(400, "Artifact data is not valid base64."); }
    if (bytes.byteLength === 0) throw new AuthError(400, "The artifact is empty.");
    if (bytes.byteLength > DEFAULT_RUNNER_LIMITS.maxArtifactBytes)
      throw new AuthError(413, `Artifact exceeds the ${DEFAULT_RUNNER_LIMITS.maxArtifactBytes} byte limit.`);
    const checksum = input.checksum?.trim() || createHash("sha256").update(bytes).digest("hex");
    const id = randomUUID();
    const now = new Date().toISOString();
    await db.insert(runArtifacts).values({
      id, runId, projectId: ctx.project.id, kind: input.kind, name: input.name, contentType: input.contentType,
      size: bytes.byteLength, checksum, data: bytes.toString("base64"), createdAt: now,
    });
    return { id, bytes: bytes.byteLength, checksum, createdAt: now };
  });

  app.post(`${base}/finish`, async (req): Promise<RunnerFinishResponse> => {
    const runId = (req.params as { runId: string }).runId;
    const ctx = requireRun(req);
    const input = runnerFinishSchema.parse(req.body);
    return db.transaction(async tx => {
      const [run] = await tx.select().from(pipelineRuns).where(eq(pipelineRuns.id, runId)).for("update");
      if (run === undefined) throw new AuthError(404, "Run not found.");
      if (run.leaseToken === null || req.headers.authorization === undefined
        || run.leaseToken !== tokenOf(req.headers.authorization)) throw new AuthError(403, "Invalid job lease token.");
      if (run.status !== "running") {
        return { ok: true as const, status: run.status, alreadyFinished: true };
      }
      if (run.leaseExpiresAt === null || new Date(run.leaseExpiresAt).getTime() <= Date.now())
        throw new AuthError(410, "Job lease expired.");
      const error = input.status === "failed"
        ? (input.error ?? "Execution failed.")
        : input.status === "cancelled"
          ? (input.error ?? "Run cancelled.")
          : (input.error ?? null);
      const now = new Date().toISOString();
      await tx.update(pipelineRuns).set({
        status: input.status,
        error,
        workspace: (input.workspace ?? null) as Record<string, unknown> | null,
        currentNode: null,
        heartbeatAt: null,
        leaseExpiresAt: null,
        finishedAt: now,
        cancelRequestedAt: null,
      }).where(eq(pipelineRuns.id, runId));
      await finishReviewChecks(tx, run, input.status);
      if (input.status === "succeeded" && run.removeActionRevision && run.actionId && run.ticketId) {
        await tx.delete(ticketActions).where(and(eq(ticketActions.id, run.actionId),
          eq(ticketActions.ticketId, run.ticketId), eq(ticketActions.revision, run.removeActionRevision)));
      }
      await emit(tx, {
        entityType: "project", entityId: ctx.project.id, type: "pipeline.run_finished",
        payload: { pipelineId: ctx.pipeline.id, runId, status: input.status },
      });
      await prunePipelineRuns(tx, ctx.pipeline);
      return { ok: true as const, status: input.status, alreadyFinished: false };
    });
  });

  // ---------- Job-scoped project services (replace direct Postgres access) ----------

  app.post(`${base}/children`, async req => {
    const ctx = requireRun(req);
    const ids = await startChildren(db, ctx.run, ctx.project.id, req.body);
    return childResults(db, ctx.run.id, ids);
  });
  app.post(`${base}/children/status`, async req => {
    const ctx = requireRun(req);
    return childResults(db, ctx.run.id, z.array(z.uuid()).min(1).max(12).parse(req.body));
  });
  app.get(`${base}/field-definitions`, async (req): Promise<FieldDefinition[]> => {
    const ctx = requireRun(req);
    const { ticket: ref } = z.object({ ticket: z.string().trim().min(1).max(200).optional() }).parse(req.query ?? {});
    const settings = await readSettings(db, ctx.project.id);
    if (ref === undefined) return settings.fields.filter(field => !field.archived);
    const ticket = await findTicket(db, ctx.project.id, ref, "Get ticket field definitions");
    return settings.fields.filter(field => appliesTo(field, ticket));
  });

  app.post(`${base}/tickets/:ref/handoff`, async req => {
    const params = req.params as { runId: string; ref: string };
    const ctx = requireRun(req);
    const ticket = await findTicket(db, ctx.project.id, params.ref, "Ticket handoff");
    const author = { authorId: ctx.run.requestedBy, authorName: ctx.pipeline.name, pipelineId: ctx.pipeline.id, runId: ctx.run.id };
    const { action, input } = z.object({ action: z.enum(["fields", "publish", "list", "get", "approval", "linkRun", "addAction", "removeAction", "getActions"]), input: z.unknown() }).parse(req.body);
    if (action === "getActions") {
      const actor = await getAuthContext(db, ctx.run.requestedBy);
      if (!grants(actor.permissions, "project:read")) throw new AuthError(403, "Reading actions requires project:read.");
      const actions = await listActions(db, { ...ticket, projectId: ctx.project.id }, grants(actor.permissions, "run:read"));
      return { ticketId: ticket.id, actions, count: actions.length };
    }
    if (action === "addAction" || action === "removeAction") {
      const actor = await getAuthContext(db, ctx.run.requestedBy);
      if (!grants(actor.permissions, "project:write")) throw new AuthError(403, "Changing actions requires project:write.");
      const change = ticketActionChange.parse(action === "addAction"
        ? { operation: "add", ticketId: ticket.id, action: input }
        : { operation: "remove", ticketId: ticket.id, key: z.object({ key: z.string() }).parse(input).key });
      return db.transaction(tx => changeTicketAction(tx, ctx.project.id, change,
        [...ctx.run.ancestors, ctx.pipeline.id]));
    }
    if (action === "linkRun") {
      const { preventManualChanges } = z.object({ preventManualChanges: z.boolean().default(false) }).parse(input);
      return db.transaction(async tx => {
        // Manual edits and approval decisions take this same row lock before checking for an active run.
        const [target] = await tx.select({ id: tickets.id }).from(tickets).where(eq(tickets.id, ticket.id)).for("update");
        if (!target) throw new AuthError(404, "Ticket not found.");
        const [linked] = await tx.update(pipelineRuns).set({
          ticketId: target.id,
          // A later link to the same ticket may strengthen the lock, never release it.
          ...(preventManualChanges && { preventManualChanges: true }),
        }).where(and(
          eq(pipelineRuns.id, ctx.run.id), eq(pipelineRuns.status, "running"),
          eq(pipelineRuns.leaseToken, ctx.leaseToken), sql`${pipelineRuns.leaseExpiresAt} > clock_timestamp()`,
          or(isNull(pipelineRuns.ticketId), eq(pipelineRuns.ticketId, target.id)),
        )).returning({ runId: pipelineRuns.id, runNumber: pipelineRuns.number, pipelineId: pipelineRuns.pipelineId });
        if (!linked) throw new AuthError(409, "This run is no longer active or is already linked to another ticket.");
        return { ...linked, ticketId: target.id, ticketNumber: ticket.number };
      });
    }
    if (action === "approval") return submitApproval(db, ticket.id, input, {
      pipelineId: ctx.pipeline.id, pipelineName: ctx.pipeline.name, runId: ctx.run.id, runNumber: ctx.run.number,
    }, ctx.run.sourceEvent === "approval.rejected" ? ctx.run.values : null);
    if (action === "publish") return publishArtifact(db, ticket.id, input, author);
    if (action === "list") return listArtifacts(db, ticket.id);
    if (action === "get") {
      const selector = z.object({ key: artifactKey, version: z.number().int().positive().optional() }).parse(input);
      return getArtifact(db, ticket.id, selector);
    }
    const patch = fieldPatch.extend({ single: z.object({ key: fieldKey, raw: z.string() }).optional() }).parse(input);
    return db.transaction(async tx => {
      const [locked] = await tx.select().from(tickets).where(eq(tickets.id, ticket.id)).for("update");
      if (!locked) throw new AuthError(404, "Ticket not found.");
      return changeFields(tx, locked, patch, author, {
        single: patch.single,
        dispatchedAt: ctx.run.createdAt, ancestors: [...ctx.run.ancestors, ctx.pipeline.id],
      });
    });
  });

  app.get(`${base}/tickets/:ref`, async (req): Promise<TicketDetails> => {
    const ctx = requireRun(req);
    const { ref } = req.params as { ref: string };
    return findTicket(db, ctx.project.id, decodeURIComponent(ref), "Get ticket details");
  });

  app.post(`${base}/tickets`, async (req): Promise<{ id: string; number: number; boardId: string }> => {
    const ctx = requireRun(req);
    const actor = await getAuthContext(db, ctx.run.requestedBy);
    if (!grants(actor.permissions, "project:write"))
      throw new AuthError(403, "Creating tickets requires project:write.");
    const { dedupeKey, ...input } = createTicketSchema.extend({
      dedupeKey: z.string().trim().min(1).max(200).optional(),
    }).parse(req.body);
    return db.transaction(async tx => {
      const { id, number, boardId } = await createTicket(tx, ctx.project.id, input, {
        authorId: actor.user.id, authorName: ctx.pipeline.name, pipelineId: ctx.pipeline.id, runId: ctx.run.id,
      }, { dedupeKey, ancestors: [...ctx.run.ancestors, ctx.pipeline.id] });
      return { id, number, boardId };
    });
  });

  app.post(`${base}/tickets/edit`, async (req): Promise<{ number: number }> => {
    const runId = (req.params as { runId: string }).runId;
    const ctx = requireRun(req);
    const changes = z.object({
      ticketId: z.string().min(1).max(200),
      title: z.string().min(1).max(200).optional(),
      description: z.string().max(20_000).optional(),
      statusId: z.uuid().optional(),
      typeId: z.uuid().optional(),
      labels: ticketLabelsSchema.optional(),
    }).refine(v => ticketEditFields.some(field => v[field] !== undefined),
      "Pass at least one field to change.").parse(req.body);
    const ticket = await findTicket(db, ctx.project.id, changes.ticketId, "Edit ticket");
    for (const [field, kind, what] of [["statusId", "board.columns", "column"], ["typeId", "board.types", "type"]] as const) {
      const id = changes[field];
      if (id !== undefined && !(await boardVocabulary(db, ctx.project.id, ticket.boardId, kind)).some(row => row.id === id))
        throw new AuthError(400, `Edit ticket: that ${what} is not an entry of this ticket's board.`);
    }
    return db.transaction(async tx => {
      const [prior] = await tx.select().from(tickets).where(eq(tickets.id, ticket.id)).for("update");
      if (!prior) throw new AuthError(404, "Ticket not found.");
      const [updated] = await tx.update(tickets).set({
        ...(changes.title !== undefined ? { title: changes.title } : {}),
        ...(changes.description !== undefined ? { description: changes.description } : {}),
        ...(changes.statusId !== undefined ? { statusId: changes.statusId } : {}),
        ...(changes.typeId !== undefined ? { typeId: changes.typeId } : {}),
        ...(changes.labels !== undefined ? { labels: changes.labels } : {}),
        updatedAt: new Date().toISOString(),
      }).where(and(eq(tickets.id, ticket.id), eq(tickets.projectId, ctx.project.id))).returning();
      if (updated === undefined) throw new AuthError(404, `Edit ticket: ticket #${ticket.number} disappeared during the run.`);
      if (updated.typeId !== prior.typeId) await changeFields(tx, updated, { values: {} }, {
        authorId: ctx.run.requestedBy, authorName: ctx.pipeline.name, pipelineId: ctx.pipeline.id, runId,
      }, { previousType: prior.typeId, dispatchedAt: ctx.run.createdAt, ancestors: [...ctx.run.ancestors, ctx.pipeline.id] });
      const fields: TicketEditField[] = ticketEditFields.filter(field => changes[field] !== undefined);
      await tx.execute(sql`INSERT INTO events (entity_type, entity_id, type, payload)
        VALUES ('project', ${ctx.project.id}, 'ticket.edited', ${JSON.stringify({
          ticketId: ticket.id, runId, pipelineId: ctx.pipeline.id, fields,
        })}::jsonb)`);
      const event = changes.statusId !== undefined && prior.statusId !== changes.statusId ? "ticket.moved" : "ticket.updated";
      const ancestors = [...ctx.run.ancestors, ctx.pipeline.id];
      await onTicketEvent(tx, event, updated, ancestors);
      return { number: ticket.number };
    });
  });

  app.get(`${base}/tickets/:ref/comments`, async (req): Promise<TicketComment[]> => {
    const ctx = requireRun(req);
    const { ref } = req.params as { ref: string };
    const ticket = await findTicket(db, ctx.project.id, decodeURIComponent(ref), "Get ticket comments");
    const rows = await db.select().from(ticketComments)
      .where(and(eq(ticketComments.projectId, ctx.project.id), eq(ticketComments.ticketId, ticket.id)))
      .orderBy(asc(ticketComments.createdAt), asc(ticketComments.id)).limit(500);
    return rows.map(toTicketComment);
  });

  app.post(`${base}/tickets/comments`, async (req): Promise<TicketComment> => {
    const runId = (req.params as { runId: string }).runId;
    const ctx = requireRun(req);
    const input = z.object({
      ticketId: z.string().min(1).max(200),
      body: ticketCommentBodySchema,
    }).parse(req.body);
    const ticket = await findTicket(db, ctx.project.id, input.ticketId, "Add ticket comment");
    const [row] = await db.insert(ticketComments).values({
      projectId: ctx.project.id,
      ticketId: ticket.id,
      authorType: "pipeline",
      authorId: null,
      authorName: ctx.pipeline.name,
      pipelineId: ctx.pipeline.id,
      runId,
      body: input.body,
    }).returning();
    if (!row) throw new AuthError(500, "Could not add the ticket comment.");
    return toTicketComment(row);
  });

  app.get(`${base}/boards`, async (req) => {
    const ctx = requireRun(req);
    await ensureDefaultBoard(db, ctx.project.id);
    const rows = await db.select({ id: boards.id, name: boards.name, description: boards.description, icon: boards.icon, color: boards.color })
      .from(boards).where(eq(boards.projectId, ctx.project.id)).orderBy(asc(boards.createdAt), asc(boards.id));
    return rows;
  });

  app.get(`${base}/boards/:boardId/vocabulary`, async (req) => {
    const params = req.params as { runId: string; boardId: string };
    const ctx = requireRun(req);
    const query = z.object({ kind: z.enum(["types", "columns"]).default("columns") }).parse(req.query ?? {});
    const ref = params.boardId === "default" ? undefined : decodeURIComponent(params.boardId);
    let boardRow;
    if (ref === undefined || ref.trim() === "") boardRow = await ensureDefaultBoard(db, ctx.project.id);
    else if (UUID_RE.test(ref)) {
      const [byId] = await db.select().from(boards).where(and(eq(boards.id, ref), eq(boards.projectId, ctx.project.id))).limit(1);
      if (byId === undefined) throw new AuthError(404, "That board was not found in this project.");
      boardRow = byId;
    } else {
      const [byName] = await db.select().from(boards)
        .where(and(sql`lower(${boards.name}) = lower(${ref})`, eq(boards.projectId, ctx.project.id))).limit(1);
      if (byName !== undefined) boardRow = byName;
      else {
        // Preserve the runtime's clear error for a missing named board.
        throw new AuthError(404, `Board “${ref}” was not found in this project.`);
      }
    }
    const kind = query.kind === "types" ? "board.types" : "board.columns";
    const rows = await boardVocabulary(db, ctx.project.id, boardRow!.id, kind);
    return rows.map(row => ({ id: row.id, name: row.name }));
  });

  app.post(`${base}/memory`, async (req): Promise<MemoryBundle> => {
    const ctx = requireRun(req);
    const input = z.object({ requirements: z.array(memoryRequirementSchema).max(20) }).parse(req.body);
    const rows = await db.select().from(memoryEntries).where(eq(memoryEntries.projectId, ctx.project.id));
    const entries = rows.map(row => ({
      id: row.id,
      kind: row.kind,
      key: row.key,
      title: row.title,
      summary: row.summary,
      value: row.value,
      sections: row.sections,
      sourceType: row.sourceType,
      status: row.status,
      verifiedAt: new Date(row.verifiedAt).toISOString(),
      ttlDays: row.ttlDays,
      updatedAt: new Date(row.updatedAt).toISOString(),
    }));
    return assembleMemoryBundle(input.requirements, entries);
  });

  app.post(`${base}/llm/complete`, async (req) => {
    const { run, project } = requireRun(req);
    const input = llmCompleteSchema.parse(req.body);
    const llmNode = input.llmNodeId === undefined ? undefined
      : run.graph.nodes.find(node => node.id === input.llmNodeId && node.kind === "llm");
    if (input.llmNodeId !== undefined && llmNode === undefined) {
      throw new AuthError(400, "LLM node was not found in this run's graph.");
    }
    const cfg = await llmProviders.resolve(input.providerId, input.model);
    const systemBlocks = input.systemPrompt === undefined ? [] : parseImageContent(input.systemPrompt);
    const systemImages = systemBlocks.filter(block => block.type === "image");
    const content = await modelContent(db, project.id,
      [...systemImages, ...parseImageContent(input.prompt)], new Map<string, ChatContentPart>());
    const systemPrompt = input.systemPrompt === undefined ? undefined : textContent(systemBlocks);
    try {
      return await chatCompletionReply(cfg, content, {
        ...(input.model !== undefined ? { model: input.model } : {}),
        ...(systemPrompt !== undefined ? { systemPrompt } : {}),
        ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
        ...(input.reasoningEffort !== undefined ? { reasoningEffort: input.reasoningEffort } : {}),
        ...(input.responseFormat !== undefined ? { responseFormat: input.responseFormat } : {}),
        timeoutMs: input.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS,
        fetchImpl: providerModelFetch(cfg.kind, input.conversationId ?? run.id,
          llmNode?.logRawHttp === false ? undefined
            : recordedModelFetch(db, req.log, run.id, input.llmNodeId, cfg.apiKey)),
      });
    } catch (err) { throw llmAgentError(err); }
  });

  app.post(`${base}/llm/chat`, async (req) => {
    const { run, project } = requireRun(req);
    const input = llmChatSchema.parse(req.body);
    const agent = input.agentNodeId === undefined ? undefined
      : run.graph.nodes.find(node => node.id === input.agentNodeId && node.kind === "agent");
    if (input.agentNodeId !== undefined && agent === undefined) {
      throw new AuthError(400, "Agent node was not found in this run's graph.");
    }
    const maxMessages = agent?.maxMessages ?? DEFAULT_AGENT_MESSAGE_LIMIT;
    if (input.messages.length > maxMessages) {
      throw new AuthError(400, "Agent conversation has " + input.messages.length + " messages. Max messages is " + maxMessages + ".");
    }
    const cfg = await llmProviders.resolve(input.providerId, input.model);
    const cache = new Map<string, ChatContentPart>();
    const systemImageBlocks = input.messages.flatMap(message =>
      message.role === "system" ? parseImageContent(message.content).filter(block => block.type === "image") : []);
    let attachedSystemImages = systemImageBlocks.length === 0;
    const messages: ChatMessage[] = [];
    for (const message of input.messages) {
      const blocks = parseImageContent(message.content);
      let content: ChatContent;
      if (message.role === "user") {
        content = await modelContent(db, project.id, [...(attachedSystemImages ? [] : systemImageBlocks), ...blocks], cache);
        attachedSystemImages = true;
      } else content = message.role === "system" ? textContent(blocks) : message.content;
      messages.push({
        role: message.role, content,
        ...(message.reasoning_content !== undefined ? { reasoning_content: message.reasoning_content } : {}),
        ...(message.tool_call_id !== undefined ? { tool_call_id: message.tool_call_id } : {}),
        ...(message.tool_calls !== undefined ? { tool_calls: message.tool_calls } : {}),
      });
    }
    if (!attachedSystemImages)
      throw new AuthError(400, "Images in the system prompt need a user message to attach to.");
    try {
      const model = input.model ?? cfg.models[0];
      return await chatMessages(cfg, messages, {
        preserveReasoning: cfg.kind === "opencode-go" && model?.startsWith("deepseek-") === true,
        ...(input.model !== undefined ? { model: input.model } : {}),
        ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
        ...(input.reasoningEffort !== undefined ? { reasoningEffort: input.reasoningEffort } : {}),
        ...(input.tools !== undefined ? { tools: input.tools } : {}),
        ...(input.responseFormat !== undefined ? { responseFormat: input.responseFormat } : {}),
        timeoutMs: input.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS,
        fetchImpl: providerModelFetch(cfg.kind, input.conversationId ?? run.id,
          agent?.logRawHttp === false ? undefined
            : recordedModelFetch(db, req.log, run.id, agent?.id, cfg.apiKey)),
      });
    } catch (err) { throw llmAgentError(err); }
  });
}
