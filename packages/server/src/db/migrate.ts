import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Db } from "./client.js";

/**
 * Applies drizzle-kit migrations on boot. The folder resolves relative to this
 * file, so it works both under `tsx` (src/db/migrations) and in the built
 * image (dist/db/migrations, copied there by the build script).
 */
const migrationsFolder = fileURLToPath(new URL("./migrations", import.meta.url));

export async function runMigrations(db: Db): Promise<void> {
  await migrate(db, { migrationsFolder });
}
