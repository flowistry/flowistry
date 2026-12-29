import { and, desc, eq, getTableColumns, inArray, notInArray, or, sql } from "drizzle-orm";
import {
  checkComplete, isValidBranchName, openReview, reviewDecision, reviewReady, runnerRunRefPrefix, z,
  type CheckPlan, type CodeReview, type ReviewDetail, type ReviewEntry, type ReviewPorts, type ReviewRevision,
  type ReviewTrigger, type TicketBranch, type RepositoryProvider,
} from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import {
  codeReviews, pipelineRuns, repositories, repositoryBranches, reviewRevisions, ticketArtifacts, ticketBranches, tickets,
  type RepositoryRow, type TicketRow,
} from "../db/schema/index.js";
import { onTicketEvent } from "../pipelines/dispatch.js";
import { resolveAuth, syncRepository } from "../repositories/service.js";
import type { SecretCipher } from "../secrets/crypto.js";
import { reviewGit, sourceBranch } from "./git.js";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type BranchRow = typeof ticketBranches.$inferSelect;
type ReviewRow = typeof codeReviews.$inferSelect;
export interface ReviewContext {
  db: Db;
  cacheDir: string;
  cipher: SecretCipher;
  projectId: string;
  authorId: string;
  author: string;
  job?: { id: string; pipelineId: string; ticketId: string | null; values: Record<string, string> | null; event: string | null };
}

function requireRow<T>(row: T | undefined, name: string): T {
  if (!row) throw new AuthError(404, name + " not found in this project.");
  return row;
}
function guard(condition: unknown, message: string): asserts condition {
  if (!condition) throw new AuthError(409, message);
}
const branchScope = (projectId: string) => and(eq(tickets.projectId, projectId), eq(repositories.projectId, projectId));
function branchInfo(row: BranchRow, repository: string, ticketNumber: number): TicketBranch {
  return { ...row, repository, ticketNumber, sourceBranch: sourceBranch(row) };
}
export function branchPorts(b: TicketBranch): ReviewPorts {
  return { branchId: b.id, repository: b.repositoryId, target: b.target, sourceBranch: b.sourceBranch, base: b.base, head: b.head };
}
export function reviewPorts(r: CodeReview, feedback = ""): ReviewPorts {
  const v = r.revision;
  return { ...branchPorts(r.branch), reviewId: r.id, reviewNumber: String(r.number), revision: String(v.number),
    head: v.head, base: v.base, sourceBranch: sourceBranch({ ...r.branch, head: v.head }), status: r.status,
    checks: JSON.stringify(v.checks), ready: String(reviewReady(v.checks)), summary: v.summary, feedback,
    entries: JSON.stringify(v.entries) };
}
function entry(ctx: ReviewContext, action: ReviewEntry["action"], text = ""): ReviewEntry {
  return { action, text, author: ctx.author, authorId: ctx.authorId, at: new Date().toISOString(),
    ...(ctx.job && { runId: ctx.job.id }) };
}
type Locked = { ticket: TicketRow; repo: RepositoryRow; branch: BranchRow };
async function lockBranch(tx: Tx, ctx: ReviewContext, branchId: string): Promise<Locked> {
  const [row] = await tx.select({ branch: ticketBranches, ticket: tickets, repo: repositories })
    .from(ticketBranches).innerJoin(tickets, eq(ticketBranches.ticketId, tickets.id))
    .innerJoin(repositories, eq(ticketBranches.repositoryId, repositories.id))
    .where(and(branchScope(ctx.projectId), eq(ticketBranches.id, z.uuid().parse(branchId))))
    .for("update", { of: ticketBranches });
  const locked = requireRow(row, "Ticket branch");
  if (ctx.job?.ticketId) guard(ctx.job.ticketId === locked.ticket.id, "The job is linked to another ticket.");
  return locked;
}
function present({ ticket, repo, branch }: Locked, review: ReviewRow, revision: ReviewRevision): CodeReview {
  return { ...review, branch: branchInfo(branch, repo.name, ticket.number), revision };
}
async function signal(tx: Tx, locked: Locked, review: CodeReview, event: ReviewTrigger, text = "") {
  const { entries: _, ...reviewValues } = reviewPorts(review, text);
  // Detailed reports are available through review.get without duplicating them in every job.
  reviewValues.checks = JSON.stringify(review.revision.checks.map(({ details, ...check }) => check));
  await onTicketEvent(tx, event, { ...locked.ticket, reviewValues });
}
export async function listBranches(ctx: ReviewContext, ticketId: string) {
  const rows = await ctx.db.select({ branch: ticketBranches, repository: repositories.name, number: tickets.number })
    .from(ticketBranches).innerJoin(tickets, eq(ticketBranches.ticketId, tickets.id))
    .innerJoin(repositories, eq(ticketBranches.repositoryId, repositories.id))
    .where(and(branchScope(ctx.projectId), eq(tickets.id, z.uuid().parse(ticketId))));
  return rows.map(r => branchInfo(r.branch, r.repository, r.number));
}

export async function listReviews(ctx: ReviewContext, ticketId?: string, id?: string): Promise<CodeReview[]> {
  const rows = await ctx.db.select({ branch: ticketBranches, repository: repositories.name, number: tickets.number,
    review: codeReviews, revision: {
      ...getTableColumns(reviewRevisions),
      // The polled inbox only needs check states. Full logs and discussion belong to detail().
      checks: id ? reviewRevisions.checks : sql<ReviewRevision["checks"]>`(
        select jsonb_agg(item - 'details' - 'summary') from jsonb_array_elements(${reviewRevisions.checks}) item
      )`,
      entries: id ? reviewRevisions.entries : sql<ReviewEntry[]>`'[]'::jsonb`,
    } })
    .from(codeReviews).innerJoin(ticketBranches, eq(codeReviews.branchId, ticketBranches.id))
    .innerJoin(tickets, eq(ticketBranches.ticketId, tickets.id))
    .innerJoin(repositories, eq(ticketBranches.repositoryId, repositories.id))
    .innerJoin(reviewRevisions, and(eq(reviewRevisions.reviewId, codeReviews.id), eq(reviewRevisions.number, codeReviews.revision)))
    .where(and(branchScope(ctx.projectId), ticketId ? eq(tickets.id, z.uuid().parse(ticketId)) : undefined,
      id ? eq(codeReviews.id, z.uuid().parse(id)) : undefined)).orderBy(desc(codeReviews.updatedAt));
  return rows.map(row => ({ ...row.review, branch: branchInfo(row.branch, row.repository, row.number), revision: row.revision }));
}
export async function detail(ctx: ReviewContext, id: string): Promise<ReviewDetail> {
  const r = requireRow((await listReviews(ctx, undefined, z.uuid().parse(id)))[0], "Review");
  if (ctx.job?.ticketId) guard(ctx.job.ticketId === r.branch.ticketId, "The job is linked to another ticket.");
  const revisions = await ctx.db.select().from(reviewRevisions).where(eq(reviewRevisions.reviewId, r.id))
    .orderBy(desc(reviewRevisions.number));
  return { ...r, revisions: revisions.filter(v => v.number <= r.revision.number) };
}
export async function checkoutBranch(ctx: ReviewContext, ticketId: string, repository?: string, target?: string) {
  return ctx.db.transaction(async tx => {
    const ticket = requireRow((await tx.select().from(tickets).where(and(eq(tickets.id, z.uuid().parse(ticketId)),
      eq(tickets.projectId, ctx.projectId))).for("update"))[0], "Ticket");
    if (ctx.job?.ticketId) guard(ctx.job.ticketId === ticket.id, "The job is linked to another ticket.");
    const candidates = await tx.select().from(repositories).where(and(eq(repositories.projectId, ctx.projectId),
      repository ? or(eq(repositories.name, repository), z.uuid().safeParse(repository).success ? eq(repositories.id, repository) : undefined) : undefined));
    const repo = requireRow(candidates[0], "Repository");
    guard(candidates.length === 1, "Choose a unique repository.");
    const name = target || repo.defaultBranch;
    guard(isValidBranchName(name) && !name.startsWith("flowistry/"), "Invalid review target.");
    const [tracked] = await tx.select().from(repositoryBranches).where(and(eq(repositoryBranches.repositoryId, repo.id),
      eq(repositoryBranches.name, name)));
    guard(tracked?.syncStatus === "synced", "Choose a tracked, synced target branch.");
    let [branch] = await tx.select().from(ticketBranches).where(and(eq(ticketBranches.ticketId, ticket.id),
      eq(ticketBranches.repositoryId, repo.id), eq(ticketBranches.target, name), eq(ticketBranches.merged, false)));
    const git = reviewGit(ctx.cacheDir, repo.id);
    if (!branch) {
      const head = await git.resolve("refs/heads/" + name);
      [branch] = await tx.insert(ticketBranches).values({ ticketId: ticket.id, repositoryId: repo.id, target: name, base: head, head }).returning();
    }
    await git.pin(branch!);
    return branchInfo(branch!, repo.name, ticket.number);
  });
}

async function latest(tx: Tx, row: ReviewRow) {
  return requireRow((await tx.select().from(reviewRevisions).where(and(eq(reviewRevisions.reviewId, row.id),
    eq(reviewRevisions.number, row.revision))))[0], "Revision");
}
async function revise(tx: Tx, ctx: ReviewContext, locked: Locked, row: ReviewRow, plan: CheckPlan, summary: string,
  first = false, retry = false) {
  const [review] = await tx.update(codeReviews).set({ revision: first ? 1 : row.revision + 1, status: "open",
    updatedAt: new Date().toISOString() }).where(eq(codeReviews.id, row.id)).returning();
  const [revision] = await tx.insert(reviewRevisions).values({
    reviewId: row.id, number: review!.revision, head: locked.branch.head, base: locked.branch.base,
    checks: plan.map(({ name, required }) => ({ name, required, status: "pending" })),
    entries: [entry(ctx, retry ? "retry" : "submit")], summary,
  }).returning();
  const result = present(locked, review!, revision!);
  await signal(tx, locked, result, first ? "review.created" : "review.updated");
  return result;
}
async function active(tx: Tx, branchId: string) {
  return (await tx.select().from(codeReviews).where(and(eq(codeReviews.branchId, branchId),
    notInArray(codeReviews.status, ["closed", "merged"]))))[0];
}
export async function createReview(ctx: ReviewContext, body: unknown) {
  const input = openReview.parse(body);
  return ctx.db.transaction(async tx => {
    const locked = await lockBranch(tx, ctx, input.branchId);
    const { branch, ticket } = locked;
    guard(!branch.merged && branch.head === input.head && branch.head !== branch.base, "Push changes to the current branch first.");
    guard(!await active(tx, branch.id), "This branch already has an active review.");
    const [review] = await tx.insert(codeReviews).values({ branchId: branch.id, title: input.title || ticket.title }).returning();
    return revise(tx, ctx, locked, review!, input.checks, input.summary, true);
  });
}
export async function publishBranch(ctx: ReviewContext, inputs: ReviewPorts) {
  const { branchId, head, ref, commit, summary } = z.object({ branchId: z.uuid(), head: z.string(), ref: z.string(),
    commit: z.string(), summary: z.string().max(16000).default("") }).parse(inputs);
  guard(ctx.job && ref.startsWith(runnerRunRefPrefix(ctx.job.id)) && isValidBranchName(ref), "Expected this job's cache ref.");
  return ctx.db.transaction(async tx => {
    const locked = await lockBranch(tx, ctx, branchId);
    const { repo, ticket, branch } = locked;
    guard(!branch.merged && head === branch.head, "The ticket branch changed. Check it out again.");
    const git = reviewGit(ctx.cacheDir, repo.id);
    const next = await git.resolve(ref);
    guard(next === commit && next !== head, "Expected a new commit from this run.");
    await git.ancestor(head, next);
    const row = await active(tx, branch.id);
    const base = await git.resolve("refs/heads/" + branch.target);
    const integrated = await git.integrate(base, next);
    locked.branch = { ...branch, base, head: integrated };
    await git.pin(locked.branch);
    await tx.update(ticketBranches).set({ head: integrated, base }).where(eq(ticketBranches.id, branchId));
    if (row) await revise(tx, ctx, locked, row, (await latest(tx, row)).checks, summary);
    return { ...branchPorts(branchInfo(locked.branch, repo.name, ticket.number)), reviewId: row?.id ?? "" };
  });
}

async function lockedReview(tx: Tx, ctx: ReviewContext, id: string, revision: number, head: string) {
  const where = eq(codeReviews.id, z.uuid().parse(id));
  const first = requireRow((await tx.select().from(codeReviews).where(where))[0], "Review");
  const locked = await lockBranch(tx, ctx, first.branchId);
  const row = requireRow((await tx.select().from(codeReviews).where(where).for("update"))[0], "Review");
  guard(row.status !== "merged" && row.status !== "closed", "This review is closed.");
  const v = await latest(tx, row);
  guard(v.number === revision && v.head === head && head === locked.branch.head, "The review changed. Reload the latest revision.");
  return { locked, row, v };
}
async function save(tx: Tx, locked: Locked, row: ReviewRow, v: ReviewRevision) {
  row.updatedAt = new Date().toISOString();
  await tx.update(codeReviews).set({ updatedAt: row.updatedAt, status: row.status }).where(eq(codeReviews.id, row.id));
  await tx.update(reviewRevisions).set({ checks: v.checks, entries: v.entries })
    .where(and(eq(reviewRevisions.reviewId, row.id), eq(reviewRevisions.number, v.number)));
  return present(locked, row, v);
}
export async function updateCheck(ctx: ReviewContext, inputs: ReviewPorts, complete: boolean) {
  const job = ctx.job;
  guard(job && (job.event === "review.created" || job.event === "review.updated"), "Checks must run from a review created or updated trigger.");
  const request = z.object({ reviewId: z.uuid(), revision: z.coerce.number().int().positive(), head: z.string(),
    name: z.string().trim(), summary: z.string().max(2000).default(""), details: z.string().max(64000).default("") }).parse(inputs);
  guard(job.values?.reviewId === request.reviewId && job.values.head === request.head && job.values.revision === String(request.revision),
    "Check does not match the triggering revision.");
  return ctx.db.transaction(async tx => {
    const { locked, row, v } = await lockedReview(tx, ctx, request.reviewId, request.revision, request.head);
    guard(row.status === "open", "Checks are closed for this revision.");
    const check = v.checks.find(c => c.name === request.name);
    guard(check && !checkComplete(check), "Unknown or already completed check.");
    const now = new Date().toISOString();
    if (!complete) {
      guard(check.status === "pending", "Check already started.");
      Object.assign(check, { status: "running", pipelineId: job.pipelineId, runId: job.id, startedAt: now });
    } else {
      guard(check.status === "running" && check.runId === job.id, "Start this check in the same run first.");
      check.status = z.enum(["passed", "failed"]).parse(inputs.status);
      check.summary = request.summary;
      check.details = request.details;
      check.finishedAt = now;
      if (inputs.artifacts) {
        const ids = z.array(z.uuid()).max(50).parse(parseJson(inputs.artifacts));
        const files = await tx.select({ id: ticketArtifacts.id }).from(ticketArtifacts)
          .where(and(eq(ticketArtifacts.ticketId, locked.ticket.id), inArray(ticketArtifacts.id, ids)));
        guard(ids.length === files.length, "Choose artifacts from the reviewed ticket.");
        check.artifacts = ids;
      }
    }
    const result = await save(tx, locked, row, v);
    if (v.checks.every(checkComplete)) await signal(tx, locked, result, "review.checks_completed");
    return result;
  });
}
/** A broken or cancelled worker must not leave a revision running forever.
 * Never attach a late failure to a new revision, or overwrite another worker's result. */
export async function finishReviewChecks(tx: Tx, run: Pick<typeof pipelineRuns.$inferSelect,
  "id" | "sourceEvent" | "pipelineId" | "values" | "graph" | "ticketId">, status: string) {
  if (run.sourceEvent !== "review.created" && run.sourceEvent !== "review.updated") return;
  const values = run.values;
  if (!values?.branchId || !values.reviewId || !run.ticketId) return;
  const names = new Set(run.graph.nodes.filter(n => n.kind === "review.start_check")
    .map(n => n.inputValues?.name).filter((n): n is string => typeof n === "string").map(n => n.trim()));
  if (!names.size && !run.graph.nodes.some(n => n.kind === "review.start_check")) return;
  const [locked] = await tx.select({ branch: ticketBranches, ticket: tickets, repo: repositories })
    .from(ticketBranches).innerJoin(tickets, eq(ticketBranches.ticketId, tickets.id))
    .innerJoin(repositories, eq(ticketBranches.repositoryId, repositories.id))
    .where(and(eq(ticketBranches.id, values.branchId), eq(tickets.id, run.ticketId)))
    .for("update", { of: ticketBranches });
  if (!locked) return;
  const row = await active(tx, locked.branch.id);
  if (!row || row.status !== "open" || row.id !== values.reviewId || String(row.revision) !== values.revision) return;
  const v = await latest(tx, row);
  if (v.head !== values.head) return;
  const unfinished = v.checks.filter(c => (c.runId === run.id && c.status === "running")
    || (status !== "succeeded" && c.status === "pending" && names.has(c.name)));
  if (!unfinished.length) return;
  for (const c of unfinished) Object.assign(c, { status: "error", finishedAt: new Date().toISOString(),
    pipelineId: run.pipelineId, runId: run.id, summary: "No result reported. Run status: " + status + ". See the run log and retry checks." });
  const result = await save(tx, locked, row, v);
  if (v.checks.every(checkComplete)) await signal(tx, locked, result, "review.checks_completed");
}

export function parseJson(raw: string) {
  try { return JSON.parse(raw) as unknown; }
  catch { throw new AuthError(400, "Expected valid JSON."); }
}

export async function decide(ctx: ReviewContext, id: string, body: unknown): Promise<CodeReview> {
  const input = reviewDecision.parse(body);
  const { action, text } = input;
  if (action === "approve_merge") {
    await decide(ctx, id, { ...input, action: "approve" });
    return decide(ctx, id, { ...input, action: "merge" });
  }
  if (ctx.job && !["merge", "comment", "request_changes"].includes(action)) throw new AuthError(403, "A person must decide this review.");
  let mergedRepo: RepositoryRow | undefined;
  const result = await ctx.db.transaction(async tx => {
    const { locked, row, v } = await lockedReview(tx, ctx, id, input.revision, input.head);
    const { branch, repo } = locked;
    if (action === "retry" || action === "refresh") {
      if (action === "refresh") {
        const git = reviewGit(ctx.cacheDir, repo.id);
        const base = await git.resolve("refs/heads/" + branch.target);
        guard(base !== v.base, "Already up to date. Sync the repository first if the remote changed.");
        const head = await git.integrate(base, v.head);
        guard(head !== base, "Target already contains the changes.");
        locked.branch = { ...branch, base, head };
        await git.pin(locked.branch);
        await tx.update(ticketBranches).set({ head, base }).where(eq(ticketBranches.id, branch.id));
      } else guard(row.status === "open", "Submit changes before retrying.");
      return revise(tx, ctx, locked, row, v.checks, v.summary, false, action === "retry");
    }
    const note = entry(ctx, action, text);
    let event: ReviewTrigger | undefined;
    switch (action) {
      case "comment":
        guard(text, "Write a comment.");
        if (input.path && input.line) Object.assign(note, { path: input.path, line: input.line, side: input.side ?? "new" });
        break;
      case "request_changes":
        guard(text && row.status !== "changes_requested", "Supply feedback on an active revision.");
        row.status = "changes_requested";
        event = "review.changes_requested";
        break;
      case "approve":
        guard(row.status === "open" && reviewReady(v.checks), "Required checks and requested changes must be resolved first.");
        row.status = "approved";
        event = "review.approved";
        break;
      case "close":
        row.status = "closed";
        event = "review.closed";
        break;
      case "merge":
        guard(row.status === "approved" && reviewReady(v.checks) && v.entries.some(e => e.action === "approve" && !e.runId),
          "A human must approve this revision after all required checks pass.");
        row.status = "merged";
        event = "review.merged";
        await tx.update(ticketBranches).set({ merged: true }).where(eq(ticketBranches.id, branch.id));
        branch.merged = true;
        break;
    }
    v.entries.push(note);
    const result = await save(tx, locked, row, v);
    if (event) await signal(tx, locked, result, event, text);
    if (action === "merge") {
      const auth = await resolveAuth(ctx.db, ctx.cipher, { projectId: ctx.projectId, orgId: repo.orgId },
        repo.provider as RepositoryProvider, repo.secretId, repo.authUsername);
      await reviewGit(ctx.cacheDir, repo.id, auth).publish(repo.url, branch.target, v.base, v.head);
      mergedRepo = repo;
    }
    return result;
  });
  // A failed cache refresh cannot roll back a successful push. Normal sync retries it.
  if (mergedRepo) await syncRepository(ctx.db, ctx.cipher, ctx.cacheDir,
    { projectId: ctx.projectId, orgId: mergedRepo.orgId }, mergedRepo.id).catch(() => undefined);
  return result;
}
