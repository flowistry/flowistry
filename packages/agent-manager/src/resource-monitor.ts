import { cpus, freemem, loadavg, totalmem } from "node:os";
import { statfs } from "node:fs/promises";

export interface ResourceSnapshot {
  availableMemoryMb: number;
  totalMemoryMb: number;
  availableDiskGb: number;
  cpus: number;
  loadAverage: number[];
}

const mb = (bytes: number): number => Math.round(bytes / (1024 * 1024));
const gb = (bytes: number): number => Math.round((bytes / (1024 * 1024 * 1024)) * 10) / 10;

export async function snapshotResources(): Promise<ResourceSnapshot> {
  let availableDiskGb = 0;
  try {
    const stats = await statfs(process.env.WORKSPACES_DIR?.trim() || "/");
    availableDiskGb = gb(Number(stats.bavail) * Number(stats.bsize));
  } catch { /* report zero when statfs is unavailable */ }
  return {
    availableMemoryMb: mb(freemem()),
    totalMemoryMb: mb(totalmem()),
    availableDiskGb,
    cpus: cpus().length,
    loadAverage: loadavg(),
  };
}

/** Leaves memory/disk headroom for the manager and Docker before admitting a new runner. */
export function canAdmitRunner(
  config: { runnerMemoryMb: number },
  counts: { totalRunners: number; maxRunners: number },
  resources: ResourceSnapshot,
): boolean {
  if (counts.totalRunners >= counts.maxRunners) return false;
  const headroomMb = Math.max(256, Math.round(config.runnerMemoryMb * 0.15));
  if (resources.availableMemoryMb > 0 && resources.availableMemoryMb < config.runnerMemoryMb + headroomMb) return false;
  if (resources.availableDiskGb > 0 && resources.availableDiskGb < 2) return false;
  return true;
}
