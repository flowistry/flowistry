import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, stat, statfs } from "node:fs/promises";
import type { RunnerMetricSample, RunnerResourceLimits } from "@flowistry/core";
import { JobApiError, type JobClient } from "./job-client.js";

const DEFAULT_SAMPLE_INTERVAL_MS = 2_000;
const MIN_SAMPLE_INTERVAL_MS = 250;
const MAX_QUEUED_SAMPLES = 500;
const BATCH_SIZE = 100;
const DU_TIMEOUT_MS = 3_000;

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

function parseUnsigned(text: string | null): number | null {
  if (text === null) return null;
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isSafeInteger(value) ? value : null;
}

function parsePositive(text: string | null): number | null {
  const value = parseUnsigned(text);
  return value !== null && value > 0 ? value : null;
}

async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

function statValue(text: string | null, key: string): number | null {
  if (text === null) return null;
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts[0] === key && parts[1] !== undefined) return parseUnsigned(parts[1]);
  }
  return null;
}

function subtractCache(usage: number, stats: string | null): number {
  const inactive = statValue(stats, "inactive_file") ?? statValue(stats, "total_inactive_file");
  if (inactive === null || inactive > usage) return usage;
  return usage - inactive;
}

interface MemoryReading {
  usedBytes: number;
  limitBytes: number | null;
}

/**
 * Reads the container's own cgroup first (v2, then v1) so usage tracks the whole runner, including
 * child commands. Falls back to process RSS outside a container or when cgroup files are hidden.
 * Inactive file cache is excluded to approximate the working set shown by `docker stats`.
 */
export async function readMemoryUsage(limits?: RunnerResourceLimits | undefined): Promise<MemoryReading> {
  const fallbackLimit = limits !== undefined && Number.isFinite(limits.memoryMb) && limits.memoryMb > 0
    ? Math.max(1, Math.round(limits.memoryMb * 1024 * 1024))
    : null;

  const v2Usage = parseUnsigned(await readText("/sys/fs/cgroup/memory.current"));
  if (v2Usage !== null) {
    const v2Max = (await readText("/sys/fs/cgroup/memory.max"))?.trim() ?? null;
    const cgroupLimit = v2Max === "max" ? null : parsePositive(v2Max);
    const stats = await readText("/sys/fs/cgroup/memory.stat");
    return {
      usedBytes: Math.max(0, subtractCache(v2Usage, stats)),
      limitBytes: cgroupLimit ?? fallbackLimit,
    };
  }

  const v1Usage = parseUnsigned(await readText("/sys/fs/cgroup/memory/memory.usage_in_bytes"));
  if (v1Usage !== null) {
    const cgroupLimit = parsePositive(await readText("/sys/fs/cgroup/memory/memory.limit_in_bytes"));
    const stats = await readText("/sys/fs/cgroup/memory/memory.stat");
    return {
      usedBytes: Math.max(0, subtractCache(v1Usage, stats)),
      limitBytes: cgroupLimit ?? fallbackLimit,
    };
  }

  return {
    usedBytes: Math.max(0, Math.round(process.memoryUsage().rss)),
    limitBytes: fallbackLimit,
  };
}

function workspaceSizeWithDu(root: string): Promise<number | null> {
  return new Promise(resolve => {
    execFile("du", ["-sb", "--", root], {
      timeout: DU_TIMEOUT_MS,
      killSignal: "SIGKILL",
      maxBuffer: 1024 * 1024,
      encoding: "utf8",
      windowsHide: true,
    }, (err, stdout) => {
      if (err) { resolve(null); return; }
      const match = /^(\d+)\s/.exec(String(stdout).trim());
      if (match === null) { resolve(null); return; }
      const bytes = Number(match[1]);
      resolve(Number.isSafeInteger(bytes) && bytes >= 0 ? bytes : null);
    });
  });
}

async function readWorkspaceBytes(root: string): Promise<number | null> {
  try {
    const info = await stat(root);
    if (!info.isDirectory()) return null;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return 0;
    return null;
  }
  return workspaceSizeWithDu(root);
}

interface DiskReading {
  availableBytes: number | null;
  totalBytes: number | null;
}

async function readDiskUsage(root: string): Promise<DiskReading> {
  try {
    let stats;
    try { stats = await statfs(root); }
    catch { stats = await statfs("/"); }
    const total = Math.round(Number(stats.blocks) * Number(stats.bsize));
    const available = Math.round(Number(stats.bavail) * Number(stats.bsize));
    if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(available) || available < 0) {
      return { availableBytes: null, totalBytes: null };
    }
    return {
      availableBytes: Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, available)),
      totalBytes: Math.min(Number.MAX_SAFE_INTEGER, total),
    };
  } catch {
    return { availableBytes: null, totalBytes: null };
  }
}

export async function collectMetricSample(
  workspaceRoot: string,
  limits?: RunnerResourceLimits | undefined,
  now: Date = new Date(),
): Promise<RunnerMetricSample> {
  const [memory, workspaceBytes, disk] = await Promise.all([
    readMemoryUsage(limits),
    readWorkspaceBytes(workspaceRoot),
    readDiskUsage(workspaceRoot),
  ]);
  return {
    sampleId: randomUUID(),
    at: now.toISOString(),
    memoryUsedBytes: Math.max(0, Math.round(memory.usedBytes)),
    memoryLimitBytes: memory.limitBytes,
    workspaceBytes,
    diskAvailableBytes: disk.availableBytes,
    diskTotalBytes: disk.totalBytes,
  };
}

export interface RunnerMetricsOptions {
  client: JobClient;
  workspaceRoot: string;
  limits?: RunnerResourceLimits | undefined;
  /** Defaults to RUNNER_METRICS_INTERVAL_MS or 2000 ms. */
  intervalMs?: number | undefined;
  logger?: ((message: string) => void) | undefined;
}

/**
 * Samples the runner's memory and workspace/disk while a job runs, posting small batches over the
 * lease-scoped metrics endpoint. Failures are bounded and never interrupt or delay run execution;
 * the final sample is taken before `/finish` so the graph includes the completed workspace.
 */
export class RunnerMetrics {
  private readonly client: JobClient;
  private readonly workspaceRoot: string;
  private readonly limits: RunnerResourceLimits | undefined;
  private readonly intervalMs: number;
  private readonly logger: (message: string) => void;
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;
  private busy = false;
  private fatal = false;
  private pending: RunnerMetricSample[] = [];
  private lastFailureLogAt = 0;

  constructor(options: RunnerMetricsOptions) {
    this.client = options.client;
    this.workspaceRoot = options.workspaceRoot;
    this.limits = options.limits;
    const envInterval = Number(process.env.RUNNER_METRICS_INTERVAL_MS ?? "");
    const configured = options.intervalMs
      ?? (Number.isFinite(envInterval) && envInterval > 0 ? envInterval : DEFAULT_SAMPLE_INTERVAL_MS);
    this.intervalMs = Math.max(MIN_SAMPLE_INTERVAL_MS, Math.round(configured));
    this.logger = options.logger ?? ((message: string) => console.error(message));
  }

  start(): void {
    if (this.timer !== undefined || this.stopped) return;
    void this.sampleAndFlush();
    this.timer = setInterval(() => { void this.sampleAndFlush(); }, this.intervalMs);
    this.timer.unref?.();
  }

  private async capture(): Promise<void> {
    const sample = await collectMetricSample(this.workspaceRoot, this.limits);
    this.pending.push(sample);
    if (this.pending.length > MAX_QUEUED_SAMPLES) this.pending.splice(0, this.pending.length - MAX_QUEUED_SAMPLES);
  }

  private logFailure(err: unknown): void {
    const now = Date.now();
    if (now - this.lastFailureLogAt < 30_000) return;
    this.lastFailureLogAt = now;
    this.logger(`Runner metrics report failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  private async sampleAndFlush(): Promise<void> {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      await this.capture();
      await this.flush(1);
    } catch (err) {
      this.logFailure(err);
    } finally {
      this.busy = false;
    }
  }

  private async flush(maxAttempts: number): Promise<void> {
    for (let attempt = 1; attempt <= maxAttempts && this.pending.length > 0; attempt += 1) {
      if (this.fatal) { this.pending = []; return; }
      const batch = this.pending.slice(0, BATCH_SIZE);
      try {
        await this.client.postMetrics(batch);
        this.pending.splice(0, batch.length);
        attempt -= 1;
      } catch (err) {
        if (err instanceof JobApiError) {
          if (err.status === 401 || err.status === 403 || err.status === 410) {
            this.fatal = true;
            this.pending = [];
            return;
          }
          if (err.status >= 400 && err.status < 500) {
            this.logFailure(err);
            this.pending.splice(0, batch.length);
            attempt -= 1;
            continue;
          }
        }
        if (attempt >= maxAttempts) {
          this.logFailure(err);
          return;
        }
        await sleep(250 * attempt);
      }
    }
  }

  /** Stops periodic sampling, records one final sample and flushes queued batches (bounded). */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    while (this.busy) await sleep(25);
    try {
      await this.capture();
    } catch (err) {
      this.logFailure(err);
    }
    await this.flush(2);
  }
}
