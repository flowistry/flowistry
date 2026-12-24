import type { FastifyRequest, preHandlerHookHandler } from "fastify";
import { grants, type Permission } from "@flowistry/core";
import type { Db } from "../db/client.js";
import type { UserRow } from "../db/schema/index.js";
import { applyScopes, AuthError, getAuthContext, resolveApiToken, resolveSession } from "./service.js";

export const SESSION_COOKIE = "flowistry_session";

export interface RequestAuth {
  user: UserRow;
  /** Effective granted patterns after token-scope intersection. */
  permissions: string[];
  via: "session" | "token";
}

declare module "fastify" {
  interface FastifyRequest {
    auth?: RequestAuth;
  }
}

/**
 * Resolves credentials (Bearer API token first, then the
 * session cookie) into `request.auth`. Never rejects — routes decide via
 * requireAuth/requirePermission.
 */
export async function authenticateUser(db: Db, request: FastifyRequest): Promise<void> {
  const header = request.headers.authorization;
  if (header?.startsWith("Bearer ")) {
    const raw = header.slice("Bearer ".length).trim();
    if (raw.length === 0) return;
    const resolved = await resolveApiToken(db, raw);
    if (resolved === undefined) return;
    const ctx = await getAuthContext(db, resolved.user.id);
    request.auth = {
      user: resolved.user,
      permissions: applyScopes(ctx.permissions, resolved.scopes),
      via: "token",
    };
    return;
  }
  const cookie = request.cookies[SESSION_COOKIE];
  if (cookie === undefined || cookie.length === 0) return;
  const user = await resolveSession(db, cookie);
  if (user === undefined) return;
  const ctx = await getAuthContext(db, user.id);
  request.auth = { user, permissions: ctx.permissions, via: "session" };
}

/** Route guard: requires an authenticated caller. */
export function requireAuth(): preHandlerHookHandler {
  return async (request, reply) => {
    if (request.auth === undefined) {
      return reply.code(401).send({ error: "unauthenticated" });
    }
  };
}

/** Route guard: requires at least one of the given permissions. */
export function requirePermission(...required: Permission[]): preHandlerHookHandler {
  return async (request, reply) => {
    const auth = request.auth;
    if (auth === undefined) {
      return reply.code(401).send({ error: "unauthenticated" });
    }
    if (!required.some((p) => grants(auth.permissions, p))) {
      return reply.code(403).send({ error: "forbidden", required });
    }
  };
}

/** Narrowed access to `request.auth` inside a guarded handler. */
export function authOf(request: { auth?: RequestAuth }): RequestAuth {
  if (request.auth === undefined) throw new AuthError(401, "unauthenticated");
  return request.auth;
}
