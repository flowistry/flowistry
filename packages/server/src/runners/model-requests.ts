import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { FastifyBaseLogger } from "fastify";
import type { ModelFetch } from "@flowistry/core";
import { modelFetch, withModelHeaders } from "@flowistry/core/model-fetch";
import type { Db } from "../db/client.js";
import { modelHttpChunks, modelHttpRequests } from "../db/schema/index.js";

function splitContent(content: string) {
  const chunks: string[] = [];
  const unique = new Map<string, string>();
  for (let start = 0; start < content.length;) {
    let end = Math.min(content.length, start + 64 * 1024);
    // Keep surrogate pairs together when PostgreSQL encodes each block as UTF-8.
    if (end < content.length && /[\uD800-\uDBFF]/.test(content.charAt(end - 1))) end--;
    const part = content.slice(start, end);
    const digest = createHash("sha256").update(part).digest("hex");
    unique.set(digest, part);
    chunks.push(digest);
    start = end;
  }
  return { chunks, unique };
}

function redactSecret(value: string, apiKey: string): string {
  return apiKey ? value.replaceAll(apiKey, "[redacted]") : value;
}

function responseHeaders(headers: Headers, apiKey: string): Record<string, string> {
  const hidden = /^(set-cookie|cookie|authorization|proxy-authorization|x-api-key|api-key)$/i;
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key] = hidden.test(key) ? "[redacted]" : redactSecret(value, apiKey);
  });
  return result;
}

// Successive Agent turns resend most of the conversation, including inline images.
// Share identical blocks within this run only, preserving the exact JSON string.
async function record(db: Db, runId: string, nodeId: string, startedAt: number, url: string,
  { method, headers, body = "" }: Parameters<ModelFetch>[1], apiKey: string) {
  const endpoint = new URL(url);
  endpoint.username = endpoint.password = endpoint.search = endpoint.hash = "";
  const visible = /^(accept|accept-encoding|accept-language|content-type|content-length|sec-fetch-mode|user-agent|x-opencode-session)$/i;
  const safeHeaders = Object.fromEntries(Object.entries(headers).map(([key, value]) =>
    [key, visible.test(key) ? value : "[redacted]"]));
  const { chunks, unique } = splitContent(body);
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

interface Completion {
  status: number | null;
  durationMs: number;
  error: string | null;
  responseHeaders: Record<string, string> | null;
  responseBody: string | null;
}

async function completeRecord(db: Db, runId: string, requestId: string, result: Completion) {
  const split = result.responseBody === null ? null : splitContent(result.responseBody);
  return db.transaction(async tx => {
    if (split?.unique.size) await tx.insert(modelHttpChunks).values(
      [...split.unique].map(([digest, content]) => ({ runId, digest, content })),
    ).onConflictDoNothing();
    await tx.update(modelHttpRequests).set({
      status: result.status,
      durationMs: result.durationMs,
      error: result.error,
      responseHeaders: result.responseHeaders,
      responseChunks: split?.chunks ?? null,
      responseBytes: result.responseBody === null ? null : Buffer.byteLength(result.responseBody),
    }).where(eq(modelHttpRequests.id, requestId));
  });
}

/** Observe each provider attempt after headers, tools, images and format fallbacks have been applied. */
export function recordedModelFetch(db: Db, log: FastifyBaseLogger, runId: string, nodeId: string | undefined,
  apiKey: string): ModelFetch {
  if (!nodeId) return modelFetch;
  return async (url, options) => {
    const startedAt = Date.now();
    // Neither logging latency nor a storage error should change the provider call's outcome.
    let saved: Promise<string | undefined> | undefined;
    const send = withModelHeaders(headers => {
      saved ??= record(db, runId, nodeId, startedAt, url, { ...options, headers }, apiKey).catch(() => {
        log.warn({ runId, nodeId }, "Could not record model request");
        return undefined;
      });
    });
    let status: number | null = null;
    let failure: string | null = null;
    let savedHeaders: Record<string, string> | null = null;
    let savedBody: string | null = null;
    let rawBody = "";
    try {
      const response = await send(url, options);
      status = response.status;
      savedHeaders = responseHeaders(response.headers, apiKey);
      try {
        rawBody = await response.text();
      } catch (err) {
        failure = options.signal?.aborted ? "Timed out" : "Could not read response body.";
        throw err;
      }
      savedBody = redactSecret(rawBody, apiKey);
      return {
        ok: response.ok,
        status: response.status,
        headers: response.headers,
        text: async () => rawBody,
        json: async () => JSON.parse(rawBody),
      };
    } catch (err) {
      if (status === null) failure = options.signal?.aborted ? "Timed out" : "Transport error";
      throw err;
    } finally {
      const durationMs = Date.now() - startedAt;
      const id = await saved;
      if (id) {
        try {
          await completeRecord(db, runId, id, {
            status, durationMs, error: failure, responseHeaders: savedHeaders, responseBody: savedBody,
          });
        } catch {
          log.warn({ runId, nodeId }, "Could not record model response");
        }
      }
    }
  };
}
