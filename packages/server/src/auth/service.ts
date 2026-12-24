import { and, desc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import type { AuthContext, Permission, User } from "@flowistry/core";
import type { Db } from "../db/client.js";
import { apiTokens, roles, sessions, userRoles, users } from "../db/schema/index.js";
import type { ApiTokenRow, UserRow } from "../db/schema/index.js";
import { hashPassword, verifyPassword } from "./passwords.js";
import { generateApiToken, generateSessionToken, hashToken } from "./tokens.js";

export class AuthError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

// ---------- Mapping ----------

export function toUser(row: UserRow, roleSlugs: string[]): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    status: row.status === "disabled" ? "disabled" : "active",
    createdAt: row.createdAt.toISOString(),
    roles: roleSlugs,
  };
}

/** User + granted role patterns (wildcards preserved). */
export async function getAuthContext(db: Pick<Db, "select">, userId: string): Promise<AuthContext> {
  const user = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (user[0] === undefined) throw new AuthError(401, "user not found");
  const roleRows = await db
    .select({ slug: roles.slug, permissions: roles.permissions })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.userId, userId));
  return {
    user: toUser(user[0], roleRows.map((r) => r.slug)),
    permissions: [...new Set(roleRows.flatMap((r) => r.permissions))],
  };
}

/** Intersect a user's patterns with token scopes (scopes are exact permissions). */
export function applyScopes(granted: readonly string[], scopes: readonly string[]): string[] {
  if (scopes.length === 0) return [...granted];
  if (granted.includes("*")) return [...scopes];
  return granted.filter((p) => scopes.includes(p));
}

// ---------- Users ----------

export async function findUserByEmail(db: Db, email: string): Promise<UserRow | undefined> {
  const rows = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);
  return rows[0];
}

export async function createUser(
  db: Db,
  input: { email: string; name: string; password: string; roles?: string[] | undefined },
): Promise<UserRow> {
  const rows = await db
    .insert(users)
    .values({
      email: input.email.toLowerCase(),
      name: input.name,
      passwordHash: hashPassword(input.password),
    })
    .returning();
  const row = rows[0];
  if (row === undefined) throw new AuthError(500, "insert failed");
  if (input.roles !== undefined && input.roles.length > 0) await setUserRoles(db, row.id, input.roles);
  return row;
}

/** Replace the user's global role assignments with exactly these role slugs. */
export async function setUserRoles(db: Db, userId: string, roleSlugs: string[]): Promise<void> {
  const found =
    roleSlugs.length === 0
      ? []
      : await db.select({ id: roles.id, slug: roles.slug }).from(roles).where(inArray(roles.slug, roleSlugs));
  if (found.length !== new Set(roleSlugs).size) {
    throw new AuthError(400, `unknown role slug (have: ${found.map((r) => r.slug).join(", ") || "none"})`);
  }
  await db.delete(userRoles).where(eq(userRoles.userId, userId));
  if (found.length > 0) {
    await db.insert(userRoles).values(found.map((r) => ({ userId, roleId: r.id })));
  }
}

export async function setPassword(db: Db, userId: string, password: string): Promise<void> {
  await db.update(users).set({ passwordHash: hashPassword(password) }).where(eq(users.id, userId));
}

// ---------- Sessions ----------

export async function verifyLogin(db: Db, email: string, password: string): Promise<UserRow> {
  const user = await findUserByEmail(db, email);
  // Same error for unknown email and bad password — no user enumeration.
  if (user === undefined || !verifyPassword(password, user.passwordHash)) {
    throw new AuthError(401, "invalid email or password");
  }
  if (user.status !== "active") throw new AuthError(403, "account is disabled");
  return user;
}

export async function createSession(
  db: Db,
  userId: string,
  userAgent: string | undefined,
  ttlDays: number,
): Promise<string> {
  const raw = generateSessionToken();
  await db.insert(sessions).values({
    tokenHash: hashToken(raw),
    userId,
    userAgent: userAgent ?? null,
    expiresAt: new Date(Date.now() + ttlDays * 86_400_000),
  });
  return raw;
}

export async function resolveSession(db: Db, rawToken: string): Promise<UserRow | undefined> {
  const rows = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashToken(rawToken)), gt(sessions.expiresAt, new Date())))
    .limit(1);
  const row = rows[0];
  if (row === undefined) return undefined;
  if (row.user.status !== "active") return undefined;
  return row.user;
}

export async function deleteSession(db: Db, rawToken: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(rawToken)));
}

// ---------- API tokens ----------

export interface ResolvedApiToken {
  user: UserRow;
  scopes: string[];
  tokenId: string;
}

export async function resolveApiToken(db: Db, rawToken: string): Promise<ResolvedApiToken | undefined> {
  const rows = await db
    .select({ token: apiTokens, user: users })
    .from(apiTokens)
    .innerJoin(users, eq(apiTokens.userId, users.id))
    .where(
      and(
        eq(apiTokens.tokenHash, hashToken(rawToken)),
        or(isNull(apiTokens.expiresAt), gt(apiTokens.expiresAt, new Date())),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (row === undefined || row.user.status !== "active") return undefined;
  // Fire-and-forget usage tracking; never blocks or fails the request.
  void db
    .update(apiTokens)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiTokens.id, row.token.id))
    .catch(() => undefined);
  return { user: row.user, scopes: row.token.scopes, tokenId: row.token.id };
}

export async function createApiToken(
  db: Db,
  input: { userId: string; name: string; scopes?: string[]; expiresInDays?: number },
): Promise<{ raw: string; record: ApiTokenRow }> {
  const { raw, hash } = generateApiToken();
  const rows = await db
    .insert(apiTokens)
    .values({
      tokenHash: hash,
      name: input.name,
      scopes: input.scopes ?? [],
      userId: input.userId,
      expiresAt:
        input.expiresInDays === undefined ? null : new Date(Date.now() + input.expiresInDays * 86_400_000),
    })
    .returning();
  const record = rows[0];
  if (record === undefined) throw new AuthError(500, "insert failed");
  return { raw, record };
}

export async function listApiTokens(db: Db, userId: string): Promise<ApiTokenRow[]> {
  return db.select().from(apiTokens).where(eq(apiTokens.userId, userId)).orderBy(desc(apiTokens.createdAt));
}

export async function revokeApiToken(
  db: Db,
  tokenId: string,
  ownerUserId: string,
  canManageAny = false,
): Promise<void> {
  const rows = await db.delete(apiTokens).where(eq(apiTokens.id, tokenId)).returning();
  if (rows[0] === undefined) throw new AuthError(404, "token not found");
  if (rows[0].userId !== ownerUserId && !canManageAny) throw new AuthError(403, "not your token");
}

export type { Permission };
