import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema/index.js";

export const DEFAULT_DATABASE_URL = "postgres://flowistry:flowistry@localhost:5432/flowistry";

export function createDb(
  connectionString = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL,
) {
  return drizzle(new Pool({ connectionString }), { schema });
}

export type Db = ReturnType<typeof createDb>;

/**
 * True for Postgres unique violations (23505). Drizzle wraps driver errors in
 * DrizzleQueryError, so the code can sit on the top error or its cause.
 */
export function isUniqueViolation(err: unknown): boolean {
  for (let e = err; e !== null && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: string }).code === "23505") return true;
  }
  return false;
}
