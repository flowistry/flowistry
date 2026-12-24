import { asc } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { repositories } from "../db/schema/index.js";
import type { SecretCipher } from "../secrets/crypto.js";
import { syncRepository } from "./service.js";

interface SyncLogger {
  warn(message: string): void;
  error(message: string): void;
}

/**
 * Keeps every tracked branch fresh by syncing all repositories on a fixed interval.
 * Runs are sequential and non-overlapping; creating/editing a connector also syncs it immediately.
 */
export function startRepositorySyncScheduler(options: {
  db: Db;
  cipher: SecretCipher;
  cacheDir: string;
  intervalMs: number;
  log: SyncLogger;
}): () => void {
  const { db, cipher, cacheDir, intervalMs, log } = options;
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return () => undefined;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  async function tick(): Promise<void> {
    if (stopped) return;
    try {
      const rows = await db.select({
        id: repositories.id, orgId: repositories.orgId, projectId: repositories.projectId,
      }).from(repositories).orderBy(asc(repositories.id));
      for (const row of rows) {
        if (stopped) break;
        try {
          await syncRepository(db, cipher, cacheDir, { orgId: row.orgId, projectId: row.projectId }, row.id);
        } catch (err) {
          log.warn(`Repository sync failed for ${row.id}: ${err instanceof Error ? err.message : "unknown error"}`);
        }
      }
    } catch (err) {
      log.error(`Repository sync loop could not list repositories: ${err instanceof Error ? err.message : "unknown error"}`);
    }
    if (!stopped) timer = setTimeout(() => void tick(), intervalMs);
  }

  // Refresh shortly after boot rather than waiting a full interval, without stampeding start-up.
  timer = setTimeout(() => void tick(), Math.min(intervalMs, 5_000));
  return () => {
    stopped = true;
    if (timer !== undefined) clearTimeout(timer);
  };
}
