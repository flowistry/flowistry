// Run after pnpm build. Use an isolated PostgreSQL instance with CREATEDB.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID as uuid } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FlowistryClient, graphSchema, executionOrder, reviewReady } from "@flowistry/core";
import { publishBranch } from "../dist/reviews/service.js";
import { buildServer } from "../dist/app.js";
import { createDb } from "../dist/db/client.js";
import * as t from "../dist/db/schema/index.js";
import { generateManagerToken } from "../dist/agents/service.js";
import { enqueueRun } from "../dist/pipelines/dispatch.js";
import { createTicket } from "../dist/tickets/create.js";
import { JobClient } from "../../runtime/dist/job-client.js";
import { runJob } from "../../runtime/dist/runner.js";

const url = process.env.FLOWISTRY_TEST_DATABASE_URL;
const graph = (...steps) => {
  const nodes = steps.map((step, i) => ({ ...step, label: step.kind, id: "n" + i, x: i * 320, y: 0 }));
  const g = graphSchema.parse({ version: 1, nodes, edges: nodes.slice(1).map((node, i) => ({ id: "e" + i, from: nodes[i].id, to: node.id })) });
  executionOrder(g, true);
  return g;
};
test("required checks fail closed", () => {
  const passed = { required: true, status: "passed" };
  assert(!reviewReady([]));
  assert(!reviewReady([passed, { required: false, status: "running" }]));
  assert(!reviewReady([passed, { required: true, status: "failed" }]));
  assert(reviewReady([passed, { required: false, status: "failed" }]));
});

test("ticket branch, review events, checks, discussion, stale approval and fast-forward", { skip: !url }, async test => {
  const root = mkdtempSync(join(tmpdir(), "flowistry-review-"));
  const admin = createDb(url);
  const database = "review_" + uuid().replaceAll("-", "");
  await admin.$client.query("CREATE DATABASE " + database);
  const poolUrl = new URL(url);
  poolUrl.pathname = "/" + database;
  const db = createDb(poolUrl.href);
  const originalWorkspace = process.env.FLOWISTRY_WORKSPACE_DIR;
  process.env.FLOWISTRY_WORKSPACE_DIR = join(root, "work");
  let app;
  test.after(async () => {
    if (originalWorkspace === undefined) delete process.env.FLOWISTRY_WORKSPACE_DIR;
    else process.env.FLOWISTRY_WORKSPACE_DIR = originalWorkspace;
    await app?.close();
    await db.$client.end();
    await admin.$client.query("DROP DATABASE " + database);
    await admin.$client.end();
    rmSync(root, { recursive: true, force: true });
  });
  const insert = async (table, data) => (await db.insert(table).values(data).returning())[0];
  const login = { email: "review@example.test", password: uuid() };
  const cache = join(root, "mirrors");
  mkdirSync(cache);
  app = await buildServer({ admin: login, secretsKey: randomBytes(32), repositoryCacheDir: cache,
    repositorySyncIntervalMs: 0, sessionTtlDays: 1 }, db);
  const serverUrl = await app.listen({ host: "127.0.0.1", port: 0 });
  const session = await app.inject({ method: "POST", url: "/api/auth/login", payload: login });
  assert.equal(session.statusCode, 200);
  const cookie = session.headers["set-cookie"].split(";")[0];
  const client = new FlowistryClient({ baseUrl: serverUrl + "/api", fetchImpl: (u, opts) =>
    fetch(u, { ...opts, headers: { ...opts.headers, cookie } }) });
  const pool = await insert(t.agentPools, { name: "workers" });
  const token = generateManagerToken();
  await insert(t.agentManagers, { poolId: pool.id, name: "local", tokenHash: token.hash });
  const [proj] = await db.update(t.projects).set({ agentPoolId: pool.id }).returning();
  const projectId = proj.id, user = (await db.select().from(t.users))[0].id;
  const api = client.reviews("default", projectId);
  const ticket = await db.transaction(tx => createTicket(tx, projectId, {
    title: "Preserve cursor position when editing a comment", description: "", labels: [],
  }, { authorId: user }));
  const id = uuid(), upstream = join(root, "origin.git"), seed = join(root, "seed");
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "dev", seed);
  const commit = message => git("-C", seed, "-c", "user.name=review", "-c", "user.email=review@example.test", "commit", "-qm", message);
  writeFileSync(join(seed, "readme"), "start\n");
  writeFileSync(join(seed, "package.json"), JSON.stringify({ name: "demo", private: true, scripts: { build: "node -v", typecheck: "node -v" } }));
  writeFileSync(join(seed, "pnpm-workspace.yaml"), "packages: [core]\n");
  mkdirSync(join(seed, "core"));
  writeFileSync(join(seed, "core/package.json"), JSON.stringify({ name: "@flowistry/core", scripts: { build: "node -v", test: "node -v" } }));
  execFileSync("pnpm", ["install", "--offline", "--lockfile-only"], { cwd: seed });

  git("-C", seed, "add", "-A"); commit("Initial");
  for (const dst of [upstream, join(cache, id + ".git")]) git("clone", "--bare", "-q", seed, dst);
  const base = git("-C", upstream, "rev-parse", "dev");
  await insert(t.repositories, { id, orgId: proj.orgId, projectId, name: "flowistry", url: upstream,
    createdBy: user, updatedBy: user, defaultBranch: "dev" });
  await insert(t.repositoryBranches, { repositoryId: id, name: "dev", isDefault: true, lastCommitSha: base, syncStatus: "synced" });
  const pipeline = (name, graph) => insert(t.pipelines, { projectId, name, state: "enabled", graph, automatedBy: user });
  const implementation = (first = false) => graph({ kind: "trigger" }, { kind: "review.checkout_branch" },
    { kind: "command", command: "echo 'const fixed = true;' >> 'test file.ts'" },
    { kind: "git.commit", message: "Fix cursor position" },
    { kind: "review.publish", inputValues: { summary: "Preserve editor selection" } },
    ...(first ? [{ kind: "review.create", inputValues: { summary: "Keep the selection stable while updating editor content.",
      checks: '[{"name":"Tests"}]' } }] : []));
  const first = await pipeline("Implement", implementation(true));
  const fix = await pipeline("Revise", implementation());
  for (const kind of ["review.created", "review.updated"]) {
    await pipeline(kind, graph({ kind }, { kind: "review.checkout" },
      { kind: "review.start_check", inputValues: { name: "Tests" } },
      { kind: "command", command: "test -f 'test file.ts'" },
      { kind: "review.complete_check", inputValues: { name: "Tests", status: "passed", summary: "Fixture verified" } }));
  }
  const enqueue = pl => db.transaction(tx => enqueueRun(tx, pl, { id: uuid(), requestedBy: user, ticketId: ticket.id, input: "", values: null }));
  const run = async () => {
    const runnerId = uuid();
    const assignment = (await app.inject({ method: "POST", url: "/api/agents/managers/jobs/claim",
      headers: { authorization: "Bearer " + token.raw }, payload: { runnerId } })).json().assignment;
    assert(assignment, "No job dispatched");
    const result = await runJob({ ...assignment, serverUrl, runnerId });
    assert.equal(result.status, "succeeded", result.error || "");
    assert.equal(result.exitCode, 0);
  };
  await enqueue(first); await run();
  const [review] = await api.list(ticket.id);
  const [branch] = await api.branches(ticket.id);
  assert.equal(branch.head, review.revision.head);
  const decide = (v, action, extra = {}) => api.decide(review.id, { revision: v.number, head: v.head, action, ...extra });
  const conflict = err => err.status === 409;
  await assert.rejects(decide(review.revision, "approve_merge"), conflict);
  await run();
  const v1 = (await api.get(review.id)).revision;
  assert(reviewReady(v1.checks));
  assert.match((await api.diff(review.id, 1)).diff, /test file.ts/);
  await decide(v1, "comment", { path: "test file.ts", line: 1, text: "Cover the empty selection as well." });
  await decide(v1, "request_changes", { text: "Add coverage" });
  await assert.rejects(decide(v1, "approve"), conflict);
  await enqueue(fix); await run(); await run();
  const v2 = (await api.get(review.id)).revision;
  assert.equal(v2.number, 2);
  const approvals = await Promise.allSettled([decide(v2, "approve"), decide(v2, "approve")]);
  assert.equal(approvals.filter(r => r.status === "fulfilled").length, 1);
  assert(conflict(approvals.find(r => r.status === "rejected").reason));
  await enqueue(fix); await run();
  await assert.rejects(decide(v2, "merge"), conflict);
  await run();
  const current = await api.get(review.id);
  assert.equal(current.status, "open");
  assert.equal(current.revisions.at(-1).entries[1].line, 1);
  const v3 = current.revision;
  await assert.rejects(decide(v3, "merge"), conflict);
  assert.equal(git("-C", upstream, "rev-parse", "dev"), base);
  writeFileSync(join(seed, "readme"), "upstream moved\n");
  git("-C", seed, "add", "-A"); commit("Concurrent update");
  git("-C", seed, "push", "-q", upstream, "dev");
  await assert.rejects(decide(v3, "approve_merge"), conflict);
  assert.equal((await api.get(review.id)).status, "approved");
  await client.repositories("default", projectId).sync(id);
  const refreshed = (await decide(v3, "refresh")).revision;
  const pending = (await db.select().from(t.pipelineRuns)).find(r => r.status === "queued");
  await client.pipelines("default", projectId).cancelRun(pending.pipelineId, pending.id);
  assert.equal((await api.get(review.id)).revision.checks[0].status, "error");
  await assert.rejects(decide(refreshed, "approve"), conflict);
  const v4 = (await decide(refreshed, "retry")).revision;
  await assert.rejects(decide(v4, "approve"), conflict);
  await run();
  await decide(v4, "approve_merge");
  assert.equal(git("-C", upstream, "rev-parse", "dev"), v4.head);
  assert.equal((await api.get(review.id)).status, "merged");
  await assert.rejects(decide(v4, "merge"), conflict);

  // Exercise the installed board with a deterministic model, real event dispatch, commands and Git.
  const list = () => client.pipelines("default", projectId).list();
  const replace = (await list()).map(({ id, revision }) => ({ id, revision }));
  await assert.rejects(api.setup(id, "dev", [...replace, { id: uuid(), revision: 1 }]), conflict);
  assert.equal((await list()).length, replace.length);
  const { boardId } = await api.setup(id, "dev", replace);
  assert.equal((await list()).length, 7);
  await assert.rejects(api.setup(id, "dev"), conflict);
  const tickets = client.tickets("default", projectId);
  const bug = await tickets.create({ title: "Fix the search field", boardId, labels: [], description: "Keep keyboard focus." });
  test.mock.method(JobClient.prototype, "llmComplete", async () => ({ text: JSON.stringify({
    category: "Bug", complexity: "Small", risk: "Low", automation: "Automatic", criteria: "Keep keyboard focus",
  }) }));
  let attempt = 0;
  test.mock.method(JobClient.prototype, "llmChat", async ({ messages }) => {
    if (messages[0].content.includes("Review the diff")) return {
      text: JSON.stringify({ verdict: attempt === 1 ? "failed" : "passed", findings: "Check the keyboard behaviour" }), toolCalls: [],
    };
    if (messages.length === 2) return { text: "", toolCalls: [{ id: uuid(), name: "write_file",
      arguments: JSON.stringify({ path: "search.ts", content: "// Handle keyboard focus. Revision " + (++attempt) }) }] };
    return { text: JSON.stringify({ summary: "Keep keyboard focus" }), toolCalls: [] };
  });
  await run(); // Triage
  assert.equal((await tickets.get(bug.number)).fields.dev_automation, "Automatic");
  await run(); // Implement
  await run(); await run(); await run(); // independent checks and request changes
  const [initial] = await api.list(bug.id);
  assert.equal(initial.status, "changes_requested");
  await run(); // Revise
  await run(); await run(); await run();
  const [ready] = await api.list(bug.id);
  assert.equal(ready.revision.number, 2);
  assert.equal(ready.revision.base, v4.head);
  assert(reviewReady(ready.revision.checks), JSON.stringify(ready.revision.checks));
  await api.decide(ready.id, { action: "approve_merge", revision: 2, head: ready.revision.head });
  await run(); // Finish
  const done = (await tickets.statuses(boardId)).find(c => c.name === "Done");
  assert.equal((await tickets.get(bug.number)).statusId, done.id);

  // Features must stay manual, even if the classification model asks to automate.
  test.mock.method(JobClient.prototype, "llmComplete", async () => ({ text: JSON.stringify({
    category: "Feature", complexity: "Small", risk: "Low", automation: "Automatic", criteria: "Use keyboard shortcuts",
  }) }));
  const feature = await tickets.create({ title: "Shortcuts", description: "", labels: [], boardId });
  await run();
  assert.equal((await tickets.get(feature.number)).fields.dev_automation, "Manual");
  const [action] = await tickets.actions(feature.number);
  await tickets.launchAction(feature.number, action.id, { confirmed: true, requestId: uuid(),
    revision: action.revision, pipelineRevision: action.pipelineRevision, values: {} });
  await run();
  assert.equal((await api.list(feature.id)).length, 1);

  // Two runners started from the same snapshot. Only one can advance the ticket.
  const again = await api.checkout(ticket.id, id, "dev");
  const mirror = (...args) => git("-C", join(cache, id + ".git"), ...args);
  const attempts = await Promise.allSettled(["one", "two"].map(async message => {
    const job = { id: uuid(), ticketId: ticket.id, pipelineId: first.id, values: null, event: null };
    const ref = "refs/heads/flowistry/runs/" + job.id + "/work";
    const commit = mirror("-c", "user.name=review", "-c", "user.email=a@b.test", "commit-tree",
      again.head + "^{tree}", "-p", again.head, "-m", message);
    mirror("update-ref", ref, commit);
    return publishBranch({ db, cacheDir: cache, projectId, job }, { branchId: again.id, head: again.head, ref, commit });
  }));
  assert.equal(attempts.filter(r => r.status === "fulfilled").length, 1);
  assert.match(attempts.find(r => r.status === "rejected").reason.message, /ticket branch changed/);
});
