import type { FastifyInstance } from "fastify";
import {
  createApiTokenRequestSchema,
  grants,
  loginRequestSchema,
  type ApiToken,
  type CreatedApiToken,
} from "@flowistry/core";
import type { Db } from "../db/client.js";
import type { ApiTokenRow } from "../db/schema/index.js";
import { emit } from "../events/repository.js";
import type { ServerConfig } from "../config.js";
import { SESSION_COOKIE, authOf, requireAuth, requirePermission } from "./middleware.js";
import {
  AuthError,
  createApiToken,
  createSession,
  deleteSession,
  getAuthContext,
  listApiTokens,
  revokeApiToken,
  verifyLogin,
} from "./service.js";

function toApiToken(row: ApiTokenRow): ApiToken {
  return {
    id: row.id,
    name: row.name,
    scopes: row.scopes,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  };
}

export function registerAuthRoutes(app: FastifyInstance, db: Db, config: ServerConfig): void {
  app.post(
    "/api/auth/login",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const body = loginRequestSchema.parse(request.body);
      const user = await verifyLogin(db, body.email, body.password);
      const raw = await createSession(db, user.id, request.headers["user-agent"], config.sessionTtlDays);
      reply.setCookie(SESSION_COOKIE, raw, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: config.sessionTtlDays * 86_400,
      });
      await emit(db, { entityType: "user", entityId: user.id, type: "user.login", payload: { via: "password" } });
      const ctx = await getAuthContext(db, user.id);
      if (body.tokenName === undefined) return ctx;
      // CLI/runtime login: mint a durable bearer token alongside the session.
      const { raw: tokenRaw, record } = await createApiToken(db, {
        userId: user.id,
        name: body.tokenName,
      });
      await emit(db, {
        entityType: "api_token",
        entityId: record.id,
        type: "api_token.created",
        payload: { name: body.tokenName, via: "login" },
      });
      return { ...ctx, apiToken: { token: tokenRaw, record: toApiToken(record) } };
    },
  );

  app.post("/api/auth/logout", async (request, reply) => {
    const cookie = request.cookies[SESSION_COOKIE];
    if (cookie !== undefined) await deleteSession(db, cookie);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { status: "ok" } as const;
  });

  app.get("/api/auth/me", { preHandler: requireAuth() }, async (request) =>
    getAuthContext(db, authOf(request).user.id),
  );

  // ---------- API tokens ----------

  app.get("/api/tokens", { preHandler: requirePermission("token:read") }, async (request) => {
    const auth = authOf(request);
    const requested = (request.query as { userId?: string }).userId ?? auth.user.id;
    if (requested !== auth.user.id && !grants(auth.permissions, "token:manage-any")) {
      throw new AuthError(403, "token:manage-any required to list another user's tokens");
    }
    return (await listApiTokens(db, requested)).map(toApiToken);
  });

  app.post(
    "/api/tokens",
    { preHandler: requirePermission("token:create") },
    async (request): Promise<CreatedApiToken> => {
      const body = createApiTokenRequestSchema.parse(request.body);
      const { raw, record } = await createApiToken(db, {
        userId: authOf(request).user.id,
        name: body.name,
        ...(body.scopes !== undefined ? { scopes: body.scopes } : {}),
        ...(body.expiresInDays !== undefined ? { expiresInDays: body.expiresInDays } : {}),
      });
      await emit(db, {
        entityType: "api_token",
        entityId: record.id,
        type: "api_token.created",
        payload: { name: body.name, scopes: body.scopes ?? [] },
      });
      return { token: raw, record: toApiToken(record) };
    },
  );

  app.delete("/api/tokens/:id", { preHandler: requirePermission("token:revoke") }, async (request) => {
    const { id } = request.params as { id: string };
    const auth = authOf(request);
    await revokeApiToken(db, id, auth.user.id, grants(auth.permissions, "token:manage-any"));
    await emit(db, { entityType: "api_token", entityId: id, type: "api_token.revoked" });
    return { status: "ok" } as const;
  });
}
