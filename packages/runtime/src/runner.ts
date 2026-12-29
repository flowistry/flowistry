import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { chmod, mkdir, rm } from "node:fs/promises";
import { dirname } from "node:path";
import {
  graphSchema,
  artifactLimit,
  jobSpecSchema,
  runnerFinishSchema,
  type JobSpec, type RunnerFinishStatus, type RunnerFinishRequest, type RunnerHeartbeatRequest,
  type WorkspaceSummary,
} from "@flowistry/core";
import { Cancellation } from "./cancellation.js";
import { executeCommand } from "./command.js";
import { execute } from "./execute.js";
import { JobApiError, JobClient, createRemoteBoardReader, createRemoteLlmClient } from "./job-client.js";
import { RunnerMetrics } from "./metrics.js";
import { EventReporter } from "./reporter.js";
import { RunWorkspace } from "./workspace.js";
import type { LlmClient, RunData } from "./nodes/types.js";

const HEARTBEAT_MS = 10_000;
const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

export interface RunJobResult {
  status: RunnerFinishStatus | "lost";
  error: string | null;
  exitCode: number;
}

async function finishWithRetry(client: JobClient, body: RunnerFinishRequest): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try { await client.finish(body); return; }
    catch (err) {
      lastError = err;
      if (err instanceof JobApiError && err.status >= 400 && err.status < 500 && err.status !== 429) throw err;
      if (attempt < 4) await wait(300 * 2 ** (attempt - 1));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Could not finish the job.");
}

/** Executes one job in this disposable runner container and reports everything over job APIs. */
export async function runJob(spec: JobSpec): Promise<RunJobResult> {
  const cancellation = new Cancellation();
  const client = new JobClient({ serverUrl: spec.serverUrl, runId: spec.runId, leaseToken: spec.leaseToken, cancellation });
  const reporter = new EventReporter(client, spec.runId, err => {
    cancellation.cancel(`Lost job lease: ${err.message}`);
  });
  let currentNode: string | null = null;
  let finished = false;
  let heartbeatBusy = false;
  const heartbeat = async (): Promise<void> => {
    if (heartbeatBusy || finished) return;
    heartbeatBusy = true;
    try {
      const body: RunnerHeartbeatRequest = { runnerId: spec.runnerId, currentNode };
      const response = await client.heartbeat(body);
      if (response.cancelRequested) cancellation.cancel("Run cancelled.");
    } catch (err) {
      if (err instanceof JobApiError && (err.status === 401 || err.status === 403 || err.status === 410)) {
        cancellation.cancel(err.message);
      } else {
        console.error("Runner heartbeat failed:", err instanceof Error ? err.message : err);
      }
    } finally {
      heartbeatBusy = false;
    }
  };
  const heartbeatTimer = setInterval(() => { void heartbeat(); }, HEARTBEAT_MS);
  heartbeatTimer.unref?.();

  let status: RunnerFinishStatus = "failed";
  let error: string | null = null;
  let workspace: RunWorkspace | null = null;
  let workspaceSummary: WorkspaceSummary | null = null;
  let metrics: RunnerMetrics | null = null;
  try {
    const snapshot = await client.getSnapshot();
    const graph = graphSchema.parse(snapshot.graph);
    await heartbeat();
    workspace = new RunWorkspace(client, snapshot);
    metrics = new RunnerMetrics({
      client,
      workspaceRoot: workspace.rootDir,
      ...(spec.resources !== undefined ? { limits: spec.resources } : {}),
    });
    metrics.start();
    let conversationId: string | undefined;
    const llm: LlmClient = createRemoteLlmClient(client, cancellation, () => conversationId);
    const runData: RunData = {
      ticketId: snapshot.ticketId,
      review: (operation, inputs) => client.review(operation, inputs),
      action: snapshot.action,
      readFieldDefinitions: ref => client.readFieldDefinitions(ref),
      handoff: (ticketId, action, input) => client.handoff(ticketId, action, input),
      readArtifactFile: (path, root) => workspace!.readArtifactFile(path, artifactLimit, root),
      writeArtifactFile: (path, bytes, root) => workspace!.writeArtifactFile(path, bytes, root),
      executeChildren: async (targets, values, shouldWait, seconds, inputNodeId, allowDisabled) => {
        let runs = await client.startChildren(targets, values, shouldWait, inputNodeId, allowDisabled);
        const ids = runs.map(r => r.id);
        const deadline = Date.now() + seconds * 1000;
        while (shouldWait && runs.some(r => r.status === "queued" || r.status === "running")) {
          if (Date.now() >= deadline) throw new Error(`Timed out waiting for child runs ${ids.join(", ")}. They may still be running.`);
          await wait(1500);
          cancellation.throwIfCancelled();
          runs = await client.childResults(ids);
        }
        return runs;
      },
      readTicket: ref => client.readTicket(ref),
      editTicket: changes => client.editTicket(changes),
      createTicket: input => client.createTicket(input),
      readTicketComments: ref => client.readTicketComments(ref),
      addTicketComment: input => client.addTicketComment(input),
      readBoard: createRemoteBoardReader(client),
      readMemory: requirements => client.readMemory(requirements),
      readRepository: workspace.createRepositoryReader(),
      files: workspace.createWorkspaceFiles(),
      pipelineTools: Object.fromEntries((snapshot.pipelineTools ?? []).map(tool => [tool.key, tool])),
      runCommand: async request => {
        cancellation.throwIfCancelled();
        const cwd = await workspace!.resolveCommandDir(request.cwd, request.root);
        return executeCommand({
          ...request,
          onOutput: (stream, text) => {
            if (currentNode !== null) reporter.emit("log.chunk", { nodeId: currentNode, stream, text });
            request.onOutput?.(stream, text);
          },
        }, {
          cwd,
          cancellation,
          defaultMaxOutputBytes: snapshot.limits.maxOutputBytes,
        });
      },
      log: (text, level) => {
        if (currentNode !== null) reporter.emit("log.chunk", { nodeId: currentNode, stream: "log", level: level ?? "info", text });
      },
      signal: cancellation.signal,
      cloneRepository: async input => {
        cancellation.throwIfCancelled();
        return workspace!.cloneRepository(input);
      },
      commitChanges: async input => {
        cancellation.throwIfCancelled();
        return workspace!.commitChanges(input);
      },
      mergeBranches: async input => {
        cancellation.throwIfCancelled();
        return workspace!.mergeBranches(input);
      },
      pushBranch: async input => {
        cancellation.throwIfCancelled();
        return workspace!.pushBranch(input);
      },
      diffRepository: async input => {
        cancellation.throwIfCancelled();
        return workspace!.diffRepository(input);
      },
      pushUpstream: async input => {
        cancellation.throwIfCancelled();
        return workspace!.pushUpstream(input);
      },
    };
    reporter.emit("run.started", {
      runnerId: spec.runnerId,
      imageDigest: spec.runnerImageDigest ?? null,
      startedAt: new Date().toISOString(),
      capabilities: ["linux", ...(spec.requiresDind ? ["dind"] : [])],
    });
    const outcome = await execute(
      graph,
      snapshot.values ?? { text: snapshot.input },
      llm,
      {
        started: async node => {
          cancellation.throwIfCancelled();
          currentNode = node.id;
          conversationId = randomUUID();
          reporter.emit("node.started", { nodeId: node.id, label: node.label, kind: node.kind });
        },
        finished: async step => {
          reporter.emit("node.finished", { step });
        },
      },
      snapshot.sourceEvent,
      runData,
      snapshot.inputNodeId,
    );
    if (cancellation.isCancelled) {
      status = "cancelled";
      error = cancellation.reason || "Run cancelled.";
    } else if (outcome.error !== null) {
      status = "failed";
      error = outcome.error;
    } else {
      status = "succeeded";
      error = null;
    }
  } catch (err) {
    if (cancellation.isCancelled) {
      status = "cancelled";
      error = cancellation.reason || "Run cancelled.";
    } else {
      status = "failed";
      error = err instanceof Error ? err.message : "Execution failed.";
    }
  }

  finished = true;
  clearInterval(heartbeatTimer);
  try {
    if (workspace !== null) {
      try {
        const summary = await workspace.collectSummary();
        if (Object.keys(summary).length > 0) workspaceSummary = summary;
      } catch (err) {
        console.error("Workspace summary failed:", err instanceof Error ? err.message : err);
      }
    }
    if (metrics !== null) {
      await metrics.stop().catch(err => {
        console.error("Runner metrics failed:", err instanceof Error ? err.message : err);
      });
    }
    await reporter.flush();
    const finishBody = runnerFinishSchema.parse({
      status,
      error,
      traceComplete: true,
      ...(workspaceSummary !== null ? { workspace: workspaceSummary } : {}),
    });
    await finishWithRetry(client, finishBody);
    return { status, error, exitCode: 0 };
  } catch (err) {
    console.error("Runner could not report finish:", err instanceof Error ? err.message : err);
    return { status, error, exitCode: 1 };
  }
}

function readJsonBody(req: IncomingMessage, limit = 1024 * 1024): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) { reject(new Error("Request body is too large.")); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown); }
      catch { reject(new Error("Request body is not valid JSON.")); }
    });
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(text) });
  res.end(text);
}

/**
 * Idle runner entrypoint. Listens on a Unix socket inside the manager-exchanged handoff directory;
 * a JobSpec (including the lease token) is passed over that socket and stays only in memory.
 */
export async function startRunnerServer(socketPath = process.env.RUNNER_SOCKET ?? "/run/flowistry/handoff/runner.sock"): Promise<void> {
  await mkdir(dirname(socketPath), { recursive: true });
  await rm(socketPath, { force: true }).catch(() => undefined);
  let state: "ready" | "running" | "done" = "ready";
  const server = createServer((req, res) => {
    void (async () => {
      const url = req.url ?? "/";
      if (req.method === "GET" && url === "/status") {
        sendJson(res, 200, { state });
        return;
      }
      if (req.method === "POST" && url === "/job") {
        if (state !== "ready") { sendJson(res, 409, { error: `Runner is already ${state}.` }); return; }
        let spec: JobSpec;
        try {
          const body = await readJsonBody(req);
          spec = jobSpecSchema.parse(body);
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : "Invalid JobSpec." });
          return;
        }
        state = "running";
        sendJson(res, 202, { accepted: true, runnerId: spec.runnerId });
        setImmediate(() => {
          void runJob(spec).then(result => {
            state = "done";
            console.log(JSON.stringify({ event: "runner.finished", runId: spec.runId, status: result.status, exitCode: result.exitCode }));
            server.close();
            if (process.env.FLOWISTRY_RUNNER_STAY_ALIVE !== "1") process.exit(result.exitCode);
          }).catch(err => {
            state = "done";
            console.error("Runner job failed unexpectedly:", err instanceof Error ? err.message : err);
            server.close();
            if (process.env.FLOWISTRY_RUNNER_STAY_ALIVE !== "1") process.exit(1);
          });
        });
        return;
      }
      sendJson(res, 404, { error: "Not found." });
    })().catch(err => {
      if (!res.headersSent) sendJson(res, 500, { error: err instanceof Error ? err.message : "Runner error." });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, () => resolve());
  });
  await chmod(socketPath, 0o666).catch(() => undefined);
  console.log(JSON.stringify({ event: "runner.ready", socket: socketPath }));
}
