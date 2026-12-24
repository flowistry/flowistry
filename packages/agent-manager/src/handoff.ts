import { request } from "node:http";
import type { JobSpec } from "@flowistry/core";

interface UnixResponse { status: number; body: string }

function unixRequest(socketPath: string, method: string, path: string, body: unknown, timeoutMs: number): Promise<UnixResponse> {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const req = request({
      socketPath,
      path,
      method,
      headers: {
        accept: "application/json",
        ...(payload !== undefined ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {}),
      },
      timeout: timeoutMs,
    }, res => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("timeout", () => { req.destroy(new Error("Runner handoff timed out.")); });
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

export async function queryRunnerStatus(socketPath: string, timeoutMs = 1000): Promise<"ready" | "running" | "done" | null> {
  try {
    const res = await unixRequest(socketPath, "GET", "/status", undefined, timeoutMs);
    if (res.status !== 200) return null;
    const parsed = JSON.parse(res.body) as { state?: unknown };
    return parsed.state === "ready" || parsed.state === "running" || parsed.state === "done" ? parsed.state : null;
  } catch {
    return null;
  }
}

export async function handoffJob(socketPath: string, spec: JobSpec, timeoutMs = 15_000): Promise<void> {
  const res = await unixRequest(socketPath, "POST", "/job", spec, timeoutMs);
  if (res.status !== 202) throw new Error(`Runner rejected the job handoff (${res.status}): ${res.body.slice(0, 300)}`);
}
