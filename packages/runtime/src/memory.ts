import { assembleMemoryBundle, type MemoryBundle, type MemoryEntry, type MemoryRequirement } from "@flowistry/core";
import type { Pool } from "pg";

/**
 * Loads a project's active memory and resolves the pipeline's requirements against it. Memory is
 * small by design (tens of entries), so one query beats joining per requirement; staleness and
 * missing entries are decided by core, where the same rules serve the editor's preview.
 */
export async function readMemory(
  pool: Pool, projectId: string, requirements: readonly MemoryRequirement[],
): Promise<MemoryBundle> {
  const { rows } = await pool.query<MemoryEntry>(`
    SELECT id, kind, "key", title, summary, value, sections,
      source_type AS "sourceType", status, verified_at::text AS "verifiedAt",
      ttl_days AS "ttlDays", updated_at::text AS "updatedAt"
    FROM memory_entries
    WHERE project_id = $1 AND status = 'active'`, [projectId]);
  // Postgres renders `timestamptz::text` in its own format; clients and traces expect ISO strings.
  return assembleMemoryBundle(requirements, rows.map(row => ({
    ...row,
    verifiedAt: new Date(row.verifiedAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  })));
}
