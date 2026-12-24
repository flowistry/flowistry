/**
 * Whether a failed query is a unique-constraint violation (SQLSTATE 23505).
 *
 * Drizzle rethrows driver errors as `DrizzleQueryError`, which carries the pg error as `cause` and
 * no code of its own — so checking only `err.code` turns a name clash into a 500. Both levels are
 * tested, whichever driver shape the error came in.
 */
export function isUniqueViolation(err: unknown): boolean {
  const levels = [err, (err as { cause?: unknown } | null)?.cause];
  return levels.some(level => (level as { code?: string } | null | undefined)?.code === "23505");
}
