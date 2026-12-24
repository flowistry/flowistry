import { count, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  createRoleRequestSchema,
  PERMISSIONS,
  updateRoleRequestSchema,
  type Role,
} from "@flowistry/core";
import type { Db } from "../db/client.js";
import { roles, userRoles } from "../db/schema/index.js";
import type { RoleRow } from "../db/schema/index.js";
import { AuthError } from "../auth/service.js";
import { requirePermission } from "../auth/middleware.js";

function toRole(row: RoleRow): Role {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    system: row.isSystem,
    permissions: row.permissions,
  };
}

/** Every entry must be `*`, a catalog permission, or `domain:*` for a known domain. */
export function validatePermissionPatterns(patterns: readonly string[]): void {
  for (const p of patterns) {
    if (p === "*") continue;
    if (p.endsWith(":*")) {
      const domain = p.slice(0, -1); // keep the colon for prefix check
      if (!PERMISSIONS.some((c) => c.startsWith(domain))) {
        throw new AuthError(400, `unknown permission domain: ${p}`);
      }
    } else if (!(PERMISSIONS as readonly string[]).includes(p)) {
      throw new AuthError(400, `unknown permission: ${p}`);
    }
  }
}

export function registerRoleRoutes(app: FastifyInstance, db: Db): void {
  app.get("/api/roles", { preHandler: requirePermission("role:read") }, async (): Promise<Role[]> => {
    const rows = await db.select().from(roles).orderBy(roles.slug);
    return rows.map(toRole);
  });

  app.post("/api/roles", { preHandler: requirePermission("role:write") }, async (request): Promise<Role> => {
    const body = createRoleRequestSchema.parse(request.body);
    validatePermissionPatterns(body.permissions);
    let inserted: RoleRow | undefined;
    try {
      const rows = await db
        .insert(roles)
        .values({ slug: body.slug, name: body.name, description: body.description ?? null, permissions: body.permissions })
        .returning();
      inserted = rows[0];
    } catch (err) {
      if (typeof err === "object" && err !== null && (err as { code?: string }).code === "23505") {
        throw new AuthError(409, "role slug already exists");
      }
      throw err;
    }
    if (inserted === undefined) throw new AuthError(500, "insert failed");
    return toRole(inserted);
  });

  app.patch(
    "/api/roles/:id",
    { preHandler: requirePermission("role:write") },
    async (request): Promise<Role> => {
      const { id } = request.params as { id: string };
      const body = updateRoleRequestSchema.parse(request.body);
      if (body.permissions !== undefined) validatePermissionPatterns(body.permissions);
      const rows = await db
        .update(roles)
        .set({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
          ...(body.permissions !== undefined ? { permissions: body.permissions } : {}),
        })
        .where(eq(roles.id, id))
        .returning();
      if (rows[0] === undefined) throw new AuthError(404, "role not found");
      return toRole(rows[0]);
    },
  );

  app.delete("/api/roles/:id", { preHandler: requirePermission("role:write") }, async (request) => {
    const { id } = request.params as { id: string };
    const existing = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
    const role = existing[0];
    if (role === undefined) throw new AuthError(404, "role not found");
    if (role.isSystem) throw new AuthError(400, "built-in roles cannot be deleted");
    const used = await db
      .select({ n: count() })
      .from(userRoles)
      .where(eq(userRoles.roleId, id));
    if ((used[0]?.n ?? 0) > 0) throw new AuthError(409, "role is assigned to users");
    await db.delete(roles).where(eq(roles.id, id));
    return { status: "ok" } as const;
  });
}
