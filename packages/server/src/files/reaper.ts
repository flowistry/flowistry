import { and, asc, eq, lt } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { files } from "../db/schema/index.js";
import { fileIsReferenced } from "./references.js";

const FILE_REAPER_INTERVAL_MS = 60 * 60 * 1_000;
const ORPHAN_AGE_MS = 24 * 60 * 60 * 1_000;
const BATCH_SIZE = 200;

/**
 * Removes project files that are old enough to be abandoned and are not referenced by any saved
 * project content. The grace window keeps files picked for an in-progress edit or run.
 */
export async function reapOrphanedFiles(db: Db, now = Date.now()): Promise<number> {
  const cutoff = new Date(now - ORPHAN_AGE_MS).toISOString();
  const candidates = await db.select({ id: files.id, projectId: files.projectId }).from(files)
    .where(lt(files.createdAt, cutoff)).orderBy(asc(files.createdAt)).limit(BATCH_SIZE);
  let removed = 0;
  for (const candidate of candidates) {
    if (await fileIsReferenced(db, candidate.projectId, candidate.id)) continue;
    const deleted = await db.delete(files)
      .where(and(eq(files.id, candidate.id), eq(files.projectId, candidate.projectId)))
      .returning({ id: files.id });
    removed += deleted.length;
  }
  return removed;
}

export function startFileReaper(db: Db, log?: { warn: (msg: string) => void; info?: (msg: string) => void }): () => void {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  async function sweep(): Promise<void> {
    try {
      const removed = await reapOrphanedFiles(db);
      if (removed > 0) log?.info?.(`Removed ${removed} unreferenced file(s).`);
    } catch (err) {
      log?.warn(`File reaper failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!stopped) timer = setTimeout(() => void sweep(), FILE_REAPER_INTERVAL_MS);
  }
  timer = setTimeout(() => void sweep(), Math.min(FILE_REAPER_INTERVAL_MS, 60_000));
  return () => { stopped = true; if (timer !== undefined) clearTimeout(timer); };
}
