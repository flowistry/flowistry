import type { NodeContext, Ports } from "./types.js";

const DEFAULT_TIMEOUT_SECONDS = 30;
const DEFAULT_MAX_RESPONSE_BYTES = 256 * 1024;
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

class HttpRequestError extends Error {
  constructor(message: string, readonly outputs: Ports) {
    super(message);
    this.name = "HttpRequestError";
  }
}

function clip(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function parseHeaders(raw: string | undefined): Headers {
  const text = (raw ?? "").trim();
  if (text === "") return new Headers();
  const parsed = new Map<string, string>();
  const seen = new Map<string, string>();
  function add(name: string, value: string): void {
    const key = name.trim();
    if (key === "" || !HEADER_NAME.test(key))
      throw new Error(`HTTP request header name “${clip(key, 80)}” is invalid.`);
    const cleaned = value.trim();
    if (/[\r\n\0]/.test(cleaned))
      throw new Error(`HTTP request header “${key}” contains a newline or NUL byte.`);
    const folded = key.toLowerCase();
    const previous = seen.get(folded);
    if (previous !== undefined)
      throw new Error(`HTTP request defines header “${key}” more than once.`);
    seen.set(folded, key);
    parsed.set(key, cleaned);
  }
  if (text.startsWith("{")) {
    let value: unknown;
    try { value = JSON.parse(text); }
    catch { throw new Error("HTTP request headers are not valid JSON. Use a JSON object or one Name: value per line."); }
    if (value === null || typeof value !== "object" || Array.isArray(value))
      throw new Error("HTTP request headers must be a JSON object or one Name: value per line.");
    for (const [name, headerValue] of Object.entries(value as Record<string, unknown>)) {
      if (typeof headerValue !== "string" && typeof headerValue !== "number" && typeof headerValue !== "boolean")
        throw new Error(`HTTP request header “${name}” must be text, a number or a boolean.`);
      add(name, String(headerValue));
    }
  } else {
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed === "" || trimmed.startsWith("#")) continue;
      const colon = trimmed.indexOf(":");
      if (colon <= 0)
        throw new Error(`HTTP request header line “${clip(trimmed, 80)}” must be Name: value.`);
      add(trimmed.slice(0, colon), trimmed.slice(colon + 1));
    }
  }
  const headers = new Headers();
  for (const [name, value] of parsed) headers.set(name, value);
  return headers;
}

async function readBody(response: Response, maxBytes: number): Promise<{ body: string; truncated: boolean }> {
  if (response.body === null) return { body: "", truncated: false };
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value === undefined) continue;
      const chunk = Buffer.from(value);
      if (size + chunk.byteLength > maxBytes) {
        const remaining = maxBytes - size;
        if (remaining > 0) chunks.push(chunk.subarray(0, remaining));
        size = maxBytes;
        truncated = true;
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(chunk);
      size += chunk.byteLength;
    }
  } finally {
    try { reader.releaseLock(); } catch { /* stream may already be cancelled */ }
  }
  return { body: Buffer.concat(chunks, size).toString("utf8"), truncated };
}

function errorDetail(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const cause = (err as { cause?: unknown }).cause;
  if (cause instanceof Error) {
    const code = (cause as { code?: unknown }).code;
    const suffix = typeof code === "string" && !cause.message.includes(code) ? ` ${code}` : "";
    return `${err.message}: ${cause.message}${suffix}`;
  }
  return err.message;
}

/** Sends one HTTP request and returns its status, headers and (bounded) body. */
export async function httpRequest({ node, inputs }: NodeContext): Promise<Ports> {
  const rawUrl = (inputs.url ?? "").trim();
  if (rawUrl === "") throw new Error("HTTP request needs a URL.");
  let url: URL;
  try { url = new URL(rawUrl); }
  catch { throw new Error(`HTTP request URL “${clip(rawUrl, 120)}” is not valid.`); }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new Error("HTTP request URL must start with http:// or https://.");

  const method = node.method ?? "GET";
  const headers = parseHeaders(inputs.headers);
  // Fetch rejects a body on GET/HEAD; those methods always send an empty body.
  const body = method === "GET" || method === "HEAD" ? undefined : (inputs.body ?? "");
  const timeoutSeconds = node.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS;
  const maxBytes = node.maxOutputBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutSeconds * 1000);
  timer.unref?.();
  try {
    const response = await fetch(url, {
      method,
      headers,
      ...(body === undefined ? {} : { body }),
      redirect: node.followRedirects === false ? "manual" : "follow",
      signal: controller.signal,
    });
    const headerObject: Record<string, string> = {};
    for (const [name, value] of response.headers.entries()) headerObject[name] = value;
    const { body: responseBody, truncated } = await readBody(response, maxBytes);
    const ok = response.status >= 200 && response.status < 300;
    const outputs: Ports = {
      status: String(response.status),
      statusText: response.statusText,
      ok: String(ok),
      headers: JSON.stringify(headerObject),
      body: responseBody,
      truncated: String(truncated),
    };
    if (response.status >= 400 && node.failOnError !== false) {
      const detail = responseBody.trim();
      const summary = detail === "" ? "" : `: ${clip(detail, 400)}`;
      const label = response.statusText === "" ? "" : ` ${response.statusText}`;
      throw new HttpRequestError(`HTTP request failed with ${response.status}${label}${summary}`, outputs);
    }
    return outputs;
  } catch (err) {
    if (err instanceof HttpRequestError) throw err;
    if (timedOut) throw new Error(`HTTP request timed out after ${timeoutSeconds}s.`);
    throw new Error(`HTTP request failed: ${errorDetail(err)}`);
  } finally {
    clearTimeout(timer);
  }
}
