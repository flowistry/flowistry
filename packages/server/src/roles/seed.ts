import { count, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { roles, userRoles, users } from "../db/schema/index.js";
import { hashPassword } from "../auth/passwords.js";
import type { ServerConfig } from "../config.js";

/** Built-in roles; orgs can tune their permissions, deletion is blocked. */
export const BUILTIN_ROLES = [
  {
    slug: "admin",
    name: "Administrator",
    description: "Full access to everything.",
    permissions: ["*"],
  },
  {
    slug: "operator",
    name: "Operator",
    description: "Runs Flowistry: creates and dispatches tasks, manages repos and skills.",
    permissions: [
      "org:read",
      "project:read",
      "project:write",
      "task:read",
      "task:create",
      "task:update",
      "task:delete",
      "task:dispatch",
      "run:read",
      "run:cancel",
      "skill:read",
      "skill:write",
      "repo:read",
      "repo:write",
      "event:read",
      "token:read",
      "token:create",
      "token:revoke",
      "settings:read",
      "secret:read",
      "secret:write",
    ],
  },
  {
    slug: "viewer",
    name: "Viewer",
    description: "Read-only access to tasks, runs and the event stream.",
    permissions: ["org:read", "project:read", "task:read", "run:read", "skill:read", "repo:read", "event:read", "token:read", "token:create", "token:revoke", "settings:read", "secret:read"],
  },
] as const;

/** Idempotent: inserts missing built-ins, never overwrites org edits. */
export async function seedRoles(db: Db): Promise<void> {
  for (const builtin of BUILTIN_ROLES) {
    await db
      .insert(roles)
      .values({ ...builtin, permissions: [...builtin.permissions], isSystem: true })
      .onConflictDoNothing({ target: roles.slug });
  }
}

/**
 * Bootstrap admin: created when the users table is empty and the configured
 * admin credentials are present. Returns the new user's id, if any.
 */
export async function seedAdminUser(db: Db, config: ServerConfig): Promise<string | undefined> {
  const total = await db.select({ n: count() }).from(users);
  if ((total[0]?.n ?? 0) > 0) return undefined;

  const inserted = await db
    .insert(users)
    .values({
      email: config.admin.email.toLowerCase(),
      name: "Administrator",
      passwordHash: hashPassword(config.admin.password),
    })
    .returning({ id: users.id });
  const id = inserted[0]?.id;
  if (id === undefined) return undefined;

  const adminRole = await db.select({ id: roles.id }).from(roles).where(eq(roles.slug, "admin")).limit(1);
  if (adminRole[0] !== undefined) {
    await db.insert(userRoles).values({ userId: id, roleId: adminRole[0].id });
  }
  return id;
}
