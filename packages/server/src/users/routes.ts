import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  createUserRequestSchema,
  grants,
  updateUserRequestSchema,
  z,
  type User,
  type UserListResponse,
} from "@flowistry/core";
import { isUniqueViolation, type Db } from "../db/client.js";
import { roles, userRoles, users } from "../db/schema/index.js";
import { emit } from "../events/repository.js";
import { AuthError, createUser, getAuthContext, setPassword, setUserRoles, toUser } from "../auth/service.js";
import { authOf, requireAuth, requirePermission } from "../auth/middleware.js";

async function rolesByUser(db: Db): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ userId: userRoles.userId, slug: roles.slug })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id));
  const map = new Map<string, string[]>();
  for (const r of rows) {
    const list = map.get(r.userId);
    if (list === undefined) map.set(r.userId, [r.slug]);
    else list.push(r.slug);
  }
  return map;
}

export function registerUserRoutes(app: FastifyInstance, db: Db): void {
  app.get("/api/users", { preHandler: requirePermission("user:read") }, async (): Promise<UserListResponse> => {
    const [rows, roleMap] = await Promise.all([
      db.select().from(users).orderBy(users.createdAt),
      rolesByUser(db),
    ]);
    return { items: rows.map((r) => toUser(r, roleMap.get(r.id) ?? [])), nextCursor: null };
  });

  app.post("/api/users", { preHandler: requirePermission("user:write") }, async (request): Promise<User> => {
    const body = createUserRequestSchema.parse(request.body);
    let row;
    try {
      row = await createUser(db, body);
    } catch (err) {
      if (isUniqueViolation(err)) throw new AuthError(409, "email already registered");
      throw err;
    }
    await emit(db, {
      entityType: "user",
      entityId: row.id,
      type: "user.created",
      payload: { email: row.email, roles: body.roles ?? [] },
    });
    const ctx = await getAuthContext(db, row.id);
    return ctx.user;
  });

  app.patch(
    "/api/users/:id",
    { preHandler: requirePermission("user:write") },
    async (request): Promise<User> => {
      const { id } = request.params as { id: string };
      const body = updateUserRequestSchema.parse(request.body);
      const existing = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (existing[0] === undefined) throw new AuthError(404, "user not found");
      if (body.name !== undefined || body.status !== undefined) {
        await db
          .update(users)
          .set({
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.status !== undefined ? { status: body.status } : {}),
            updatedAt: new Date(),
          })
          .where(eq(users.id, id));
      }
      if (body.roles !== undefined) await setUserRoles(db, id, body.roles);
      await emit(db, { entityType: "user", entityId: id, type: "user.updated", payload: { ...body } });
      const ctx = await getAuthContext(db, id);
      return ctx.user;
    },
  );

  // Self-service or admin-managed password change.
  app.post("/api/users/:id/password", { preHandler: requireAuth() }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const auth = authOf(request);
    if (auth.user.id !== id && !grants(auth.permissions, "user:write")) {
      return reply.code(403).send({ error: "forbidden" });
    }
    const { password } = z.object({ password: z.string().min(8) }).parse(request.body);
    await setPassword(db, id, password);
    return { status: "ok" } as const;
  });
}
