import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { PassThrough } from "node:stream";

export interface GitHttpBackendResult {
  statusCode: number;
  headers: Record<string, string>;
  stream: PassThrough;
  child: ChildProcess;
}

function pktLine(text: string): Buffer {
  const payload = Buffer.from(text, "utf8");
  return Buffer.concat([Buffer.from((payload.byteLength + 4).toString(16).padStart(4, "0"), "ascii"), payload]);
}

function cleanServiceError(stderr: string, fallback: string): string {
  const text = stderr.replace(/\u001b\[[0-9;]*m/g, "").trim();
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return (lines.slice(-3).join(" ") || fallback).slice(0, 600);
}

/**
 * Serves one Git smart-HTTP request over a verified bare mirror by invoking `git upload-pack` or
 * `git receive-pack --stateless-rpc` directly. Avoiding `git http-backend` keeps the server image
 * slim (Alpine's git package does not ship it) while speaking the same protocol to git clients.
 */
export function runGitHttpBackend(input: {
  cacheDir: string;
  repositoryId: string;
  suffix: "/info/refs" | "/git-upload-pack" | "/git-receive-pack";
  method: string;
  queryString: string;
  contentType: string;
  body: Buffer;
  gitProtocol?: string | undefined;
  pushPrefix?: string | undefined;
  clientIp?: string | undefined;
}): Promise<GitHttpBackendResult> {
  const service = input.suffix === "/info/refs"
    ? new URLSearchParams(input.queryString).get("service")
    : input.suffix === "/git-receive-pack" ? "git-receive-pack" : "git-upload-pack";
  if (service !== "git-upload-pack" && service !== "git-receive-pack") {
    return Promise.reject(new Error("Unsupported Git service."));
  }
  const advertise = input.suffix === "/info/refs";
  const mirror = join(input.cacheDir, `${input.repositoryId}.git`);
  const command = service === "git-upload-pack" ? "upload-pack" : "receive-pack";
  const args = [
    command,
    "--stateless-rpc",
    ...(advertise ? ["--advertise-refs"] : []),
    mirror,
  ];
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    HOME: process.env.HOME ?? "/tmp",
    TMPDIR: process.env.TMPDIR ?? "/tmp",
    LANG: process.env.LANG ?? "C.UTF-8",
    LC_ALL: process.env.LC_ALL ?? "C.UTF-8",
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_NOSYSTEM: "1",
    ...(input.gitProtocol !== undefined && input.gitProtocol !== ""
      ? { GIT_PROTOCOL: input.gitProtocol } : {}),
    ...(input.pushPrefix !== undefined ? { FLOWISTRY_PUSH_REF_PREFIX: input.pushPrefix } : {}),
  };

  return new Promise((resolve, reject) => {
    const child = spawn("git", args, {
      cwd: input.cacheDir,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(input.body);

    const stream = new PassThrough();
    const shortName = service === "git-upload-pack" ? "upload-pack" : "receive-pack";
    const headers: Record<string, string> = {
      "content-type": advertise
        ? `application/x-git-${shortName}-advertisement`
        : `application/x-git-${shortName}-result`,
      "cache-control": "no-cache, max-age=0, must-revalidate",
    };
    if (advertise) {
      stream.write(pktLine(`# service=${service}\n`));
      stream.write(Buffer.from("0000", "ascii"));
    }

    const stderrChunks: Buffer[] = [];
    let stderrBytes = 0;
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      resolve({ statusCode: 200, headers, stream, child });
    };
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderrBytes >= 16 * 1024) return;
      const accepted = chunk.subarray(0, 16 * 1024 - stderrBytes);
      stderrBytes += accepted.byteLength;
      stderrChunks.push(accepted);
    });
    child.stdout?.on("data", (chunk: Buffer) => {
      start();
      stream.write(chunk);
    });
    child.stdout?.on("end", () => {
      if (!started) start();
      stream.end();
    });
    child.on("error", err => {
      if (!started) reject(new Error(`Could not start the Git service: ${err.message}`));
      else stream.destroy(err);
    });
    child.on("close", code => {
      if (!started) {
        const stderr = Buffer.concat(stderrChunks).toString("utf8");
        if (code === 0) start();
        else reject(new Error(cleanServiceError(stderr, `Git service exited with code ${code ?? 1}.`)));
        return;
      }
      if (code !== 0) {
        stream.end();
      }
    });
  });
}
