import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import type { ModelFetch } from "@flowistry/core";
import { modelFetch, withModelHeaders } from "@flowistry/core/model-fetch";
import type { Db } from "../db/client.js";
import { modelHttpChunks, modelHttpRequests } from "../db/schema/index.js";

// Successive Agent turns resend most of the conversation, including inline images.
// Share identical blocks within this run only, preserving the exact JSON string.
async function record(db: Db, runId: string, nodeId: string, startedAt: number, url: string,
  { method, headers, body = "" }: Parameters<ModelFetch>[1], apiKey: string) {
  const endpoint = new URL(url);
  endpoint.username = endpoint.password = endpoint.search = endpoint.hash = "";
  const visible = /^(accept|accept-encoding|accept-language|content-type|content-length|sec-fetch-mode|user-agent|x-opencode-session)$/i;
  const safeHeaders = Object.fromEntries(Object.entries(headers).map(([key, value]) =>
    [key, visible.test(key) ? value : "[redacted]"]));
  const chunks: string[] = [];
  const unique = new Map<string, string>();
  for (let start = 0; start < body.length;) {
    let end = start + 64 * 1024;
    // Keep surrogate pairs together when PostgreSQL encodes each block as UTF-8.
    if (/[\uD800-\uDBFF]/.test(body.charAt(end - 1))) end--;
    const content = body.slice(start, end);
    const digest = createHash("sha256").update(content).digest("hex");
    unique.set(digest, content);
    chunks.push(digest);
    start = end;
  }
  return db.transaction(async tx => {
    if (unique.size) await tx.insert(modelHttpChunks).values(
      [...unique].map(([digest, content]) => ({ runId, digest, content })),
    ).onConflictDoNothing();
    const [row] = await tx.insert(modelHttpRequests).values({
      runId, nodeId, method, headers: safeHeaders, chunks, bodyBytes: Buffer.byteLength(body),
      url: apiKey ? endpoint.href.replaceAll(apiKey, "[redacted]") : endpoint.href,
      startedAt: new Date(startedAt).toISOString(),
    }).returning({ id: modelHttpRequests.id });
    return row!.id;
  });
}

/** Observe each provider attempt after headers, tools, images and format fallbacks have been applied. */
export function recordedModelFetch(db: Db, log: FastifyBaseLogger, runId: string, nodeId: string | undefined,
  apiKey: string): ModelFetch {
  if (!nodeId) return modelFetch;
  return async (url, options) => {
    const startedAt = Date.now();
    // Neither logging latency nor a storage error should change the provider call's outcome.
    let saved: Promise<string | void> | undefined;
    const send = withModelHeaders(headers => {
      saved ??= record(db, runId, nodeId, startedAt, url, { ...options, headers }, apiKey).catch(() => {
        log.warn({ runId, nodeId }, "Could not record model request");
      });
    });
    let status: number | null = null;
    try {
      const response = await send(url, options);
      status = response.status;
      return response;
    } finally {
      const durationMs = Date.now() - startedAt;
      const error = status !== null ? null : options.signal?.aborted ? "Timed out" : "Transport error";
      void saved?.then(async id => {
        if (id) await db.update(modelHttpRequests).set({ status, durationMs, error }).where(eq(modelHttpRequests.id, id));
      }).catch(() => log.warn({ runId, nodeId }, "Could not update model request status"));
    }
  };
}
