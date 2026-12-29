import type { FastifyInstance, FastifyRequest } from "fastify";
import { reviewRequest, z, type ReviewPorts } from "@flowistry/core";
import { authOf, requirePermission } from "../auth/middleware.js";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { resolveOrganization, resolveProject } from "../orgs/service.js";
import type { SecretCipher } from "../secrets/crypto.js";
import { installDevelopment } from "./setup.js";
import { reviewGit } from "./git.js";
import {
  branchPorts, checkoutBranch, createReview, decide, detail, listBranches, listReviews, parseJson,
  publishBranch, reviewPorts, updateCheck, type ReviewContext,
} from "./service.js";

export function registerReviewRoutes(app: FastifyInstance, db: Db, cipher: SecretCipher, cacheDir: string) {
  const base = "/api/orgs/:org/projects/:project/reviews";
  const read = { preHandler: [requirePermission("project:read"), requirePermission("repo:read")] };
  const write = { preHandler: [...read.preHandler, requirePermission("repo:write")] };
  const context = async (req: FastifyRequest): Promise<ReviewContext> => {
    const { org, project } = z.object({ org: z.string(), project: z.string() }).parse(req.params);
    const owner = await resolveOrganization(db, org);
    const projectId = (await resolveProject(db, owner.id, project)).id;
    const { user } = authOf(req);
    return { db, cipher, cacheDir, projectId, author: user.name, authorId: user.id };
  };
  const id = (req: FastifyRequest) => z.object({ id: z.uuid() }).parse(req.params).id;
  app.get(base, read, async req => listReviews(await context(req), z.object({ ticketId: z.uuid().optional() }).parse(req.query).ticketId));
  app.get(base + "/branches", read, async req => listBranches(await context(req), z.object({ ticketId: z.uuid() }).parse(req.query).ticketId));
  app.post(base + "/branches", write, async req => {
    const { ticketId, repository, target } = z.object({ ticketId: z.uuid(), repository: z.string(), target: z.string().optional() }).parse(req.body);
    return checkoutBranch(await context(req), ticketId, repository, target);
  });
  app.get(base + "/branches/:id/diff", read, async req => {
    const ctx = await context(req);
    const branch = (await listBranches(ctx, z.object({ ticketId: z.uuid() }).parse(req.query).ticketId)).find(b => b.id === id(req));
    if (!branch) throw new AuthError(404, "Branch not found.");
    return reviewGit(cacheDir, branch.repositoryId).compare(branch.base, branch.head);
  });
  app.post(base + "/setup", { preHandler: [...write.preHandler, requirePermission("project:write"), requirePermission("task:dispatch")] },
    async req => installDevelopment(await context(req), req.body));
  app.post(base, write, async req => createReview(await context(req), req.body));
  app.get(base + "/:id", read, async req => detail(await context(req), id(req)));
  app.get(base + "/:id/diff", read, async req => {
    const { revision, previous } = z.object({ revision: z.coerce.number().int().positive(), previous: z.literal("1").optional() }).parse(req.query);
    const review = await detail(await context(req), id(req));
    const v = review.revisions.find(r => r.number === revision);
    if (!v) throw new AuthError(404, "Review revision not found.");
    const base = previous ? review.revisions.find(r => r.number === revision - 1)?.head : undefined;
    return reviewGit(cacheDir, review.branch.repositoryId).compare(base ?? v.base, v.head);
  });
  app.post(base + "/:id/decisions", write, async req => decide(await context(req), id(req), req.body));
}

export async function runReviewOperation(ctx: ReviewContext, body: unknown): Promise<ReviewPorts> {
  const { operation, inputs } = reviewRequest.parse(body);
  const job = ctx.job!;
  const ticket = inputs.ticketId || job.ticketId || "";
  if (job.ticketId && ticket !== job.ticketId) throw new AuthError(403, "Use the linked ticket.");
  if (operation === "checkout_branch") {
    if (job.event === "review.changes_requested") {
      const r = await detail(ctx, job.values?.reviewId ?? "");
      if (r.status !== "changes_requested" || r.revision.head !== job.values?.head || String(r.revision.number) !== job.values?.revision)
        throw new AuthError(409, "The requested revision has changed.");
      return branchPorts(r.branch);
    }
    return branchPorts(await checkoutBranch(ctx, ticket, inputs.repository, inputs.target));
  }
  if (operation === "branches") return { branches: JSON.stringify(await listBranches(ctx, ticket)) };
  if (operation === "publish") return publishBranch(ctx, inputs);
  if (operation === "create") return reviewPorts(await createReview(ctx, { ...inputs, checks: parseJson(inputs.checks ?? "") }));
  if (job.event?.startsWith("review.")) {
    for (const key of ["reviewId", "revision", "head"]) {
      if (inputs[key] && inputs[key] !== job.values?.[key]) throw new AuthError(409, "Expected the triggering revision.");
      inputs[key] = job.values?.[key] ?? "";
    }
  }
  const id = z.uuid().parse(inputs.reviewId);
  if (operation === "start_check" || operation === "complete_check")
    return reviewPorts(await updateCheck(ctx, inputs, operation === "complete_check"));
  if (operation === "request_changes" || operation === "comment" || operation === "merge")
    return reviewPorts(await decide(ctx, id, { ...inputs, action: operation, revision: Number(inputs.revision),
      line: inputs.line ? Number(inputs.line) : undefined }));
  const review = await detail(ctx, id);
  if ((inputs.head && review.revision.head !== inputs.head) || (inputs.revision && review.revision.number !== Number(inputs.revision)))
    throw new AuthError(409, "This revision is stale.");
  if (operation === "diff") {
    const { diff, stat, commits } = await reviewGit(ctx.cacheDir, review.branch.repositoryId).compare(review.revision.base, review.revision.head);
    return { diff, stat, commits: JSON.stringify(commits) };
  }
  return reviewPorts(review);
}
