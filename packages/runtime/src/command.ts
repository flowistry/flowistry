import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import type { CommandRequest, CommandResult } from "@flowistry/core";
import type { Cancellation } from "./cancellation.js";

export interface ExecuteCommandOptions {
  /** Absolute, already-confined working directory. */
  cwd: string;
  cancellation?: Cancellation | undefined;
  defaultMaxOutputBytes?: number | undefined;
}

const SHELL = existsSync("/bin/bash") ? "/bin/bash" : "/bin/sh";

/** A small, explicit environment allowlist: never inherit runner tokens, DB URLs or provider keys. */
export function scrubbedEnvironment(cwd: string, requiresDind: boolean): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    HOME: process.env.HOME ?? "/tmp",
    TMPDIR: process.env.TMPDIR ?? "/tmp",
    LANG: process.env.LANG ?? "C.UTF-8",
    LC_ALL: process.env.LC_ALL ?? "C.UTF-8",
    CI: "true",
    GIT_TERMINAL_PROMPT: "0",
    FLOWISTRY_WORKSPACE: cwd,
  };
  // Nested Docker is only exposed when the job explicitly asked for a DinD sidecar.
  if (requiresDind && process.env.DOCKER_HOST !== undefined && process.env.DOCKER_HOST !== "") {
    env.DOCKER_HOST = process.env.DOCKER_HOST;
  }
  return env;
}

/**
 * Executes one shell command asynchronously. The child runs in its own process group so a timeout
 * or cancellation kills the shell and every descendant it spawned, not just the top process.
 */
export async function executeCommand(request: CommandRequest, options: ExecuteCommandOptions): Promise<CommandResult> {
  const start = Date.now();
  const maxOutput = Math.max(256, request.maxOutputBytes ?? options.defaultMaxOutputBytes ?? 64 * 1024);
  const cancellation = options.cancellation;
  if (cancellation?.isCancelled === true) {
    return {
      stdout: "", stderr: cancellation.reason, exitCode: 130, ok: false, timedOut: false,
      truncated: false, durationMs: 0,
    };
  }
  return new Promise<CommandResult>((resolve, reject) => {
    const child = spawn(SHELL, ["-lc", request.command], {
      cwd: options.cwd,
      env: scrubbedEnvironment(options.cwd, request.requiresDind === true),
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
      windowsHide: true,
    });
    let settled = false;
    let timedOut = false;
    let cancelled = false;
    let timer: NodeJS.Timeout | undefined;
    let removeCancel: (() => void) | undefined;
    let stdoutSize = 0;
    let stderrSize = 0;
    let truncated = false;
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];

    const killGroup = () => {
      const pid = child.pid;
      if (pid === undefined) return;
      try { process.kill(-pid, "SIGKILL"); }
      catch {
        try { child.kill("SIGKILL"); } catch { /* already exited */ }
      }
    };
    const finishCancel = () => {
      if (settled) return;
      cancelled = true;
      killGroup();
    };

    timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      killGroup();
    }, Math.min(request.timeoutMs ?? 120_000, 3_600_000));
    timer.unref?.();
    if (cancellation !== undefined) removeCancel = cancellation.onCancel(finishCancel);

    const capture = (chunk: Buffer, stream: "stdout" | "stderr") => {
      const currentSize = stream === "stdout" ? stdoutSize : stderrSize;
      const remaining = maxOutput - currentSize;
      if (remaining <= 0) {
        if (!truncated) {
          truncated = true;
          try { request.onOutput?.(stream, "\n… output truncated.\n"); } catch { /* best effort */ }
        }
        return;
      }
      const accepted = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      if (accepted.length < chunk.length) {
        truncated = true;
        if (stream === "stdout") stdoutSize += accepted.length; else stderrSize += accepted.length;
        if (accepted.length > 0) {
          (stream === "stdout" ? stdoutChunks : stderrChunks).push(accepted);
          try { request.onOutput?.(stream, accepted.toString("utf8")); } catch { /* best effort */ }
        }
        try { request.onOutput?.(stream, "\n… output truncated.\n"); } catch { /* best effort */ }
        return;
      }
      if (stream === "stdout") stdoutSize += accepted.length; else stderrSize += accepted.length;
      (stream === "stdout" ? stdoutChunks : stderrChunks).push(accepted);
      try { request.onOutput?.(stream, accepted.toString("utf8")); } catch { /* best effort */ }
    };

    child.stdout?.on("data", (chunk: Buffer) => capture(chunk, "stdout"));
    child.stderr?.on("data", (chunk: Buffer) => capture(chunk, "stderr"));
    child.on("error", err => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      removeCancel?.();
      reject(new Error(`Could not start command: ${err.message}`));
    });
    child.on("close", (code, signal) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      removeCancel?.();
      let stdout = Buffer.concat(stdoutChunks).toString("utf8");
      let stderr = Buffer.concat(stderrChunks).toString("utf8");
      if (truncated) {
        const marker = `\n… output truncated after ${maxOutput} bytes.\n`;
        if (stdoutSize >= maxOutput) stdout += marker;
        if (stderrSize >= maxOutput) stderr += marker;
      }
      const exitCode = timedOut ? 124 : cancelled ? 130 : code ?? (signal === null ? 1 : 128);
      resolve({
        stdout, stderr, exitCode,
        ok: !timedOut && !cancelled && exitCode === 0,
        timedOut, truncated,
        durationMs: Math.max(0, Date.now() - start),
      });
    });
  });
}
