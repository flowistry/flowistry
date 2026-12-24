import { z } from "zod";

/**
 * Auth contracts shared by every module.
 *
 * Model: users hold roles; roles are rows in the database mapped to a fixed
 * permission catalog (this file). Role entries may use wildcards: `*` grants
 * everything, `task:*` grants every `task:` permission. API tokens carry an
 * optional scope list that intersects with the owner's effective permissions.
 */

// ---------- Permission catalog ----------

export const PERMISSIONS = [
  "org:read",
  "org:write",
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
  "user:read",
  "user:write",
  "role:read",
  "role:write",
  "token:read",
  "token:create",
  "token:revoke",
  "token:manage-any",
  "event:read",
  "settings:read",
  "settings:write",
  "secret:read",
  "secret:write",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const permissionSchema = z.enum(PERMISSIONS);

/** Role entries: an exact permission, `domain:*`, or `*`. */
export const permissionPatternSchema = z
  .string()
  .regex(/^(?:\*|[a-z]+:[a-z-]+|[a-z]+:\*)$/, "expected `perm`, `domain:*` or `*`");

/** True when a set of granted patterns covers `required`. */
export function grants(granted: readonly string[], required: Permission): boolean {
  return granted.some(
    (p) => p === "*" || p === required || (p.endsWith(":*") && required.startsWith(p.slice(0, -1))),
  );
}

// ---------- Users ----------

export const userStatusSchema = z.enum(["active", "disabled"]);
export type UserStatus = z.infer<typeof userStatusSchema>;

export const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  status: userStatusSchema,
  createdAt: z.iso.datetime(),
  roles: z.array(z.string()),
});
export type User = z.infer<typeof userSchema>;

/** What `GET /api/auth/me` and a successful login return. */
export const authContextSchema = z.object({
  user: userSchema,
  /** Raw granted patterns (wildcards preserved). */
  permissions: z.array(z.string()),
});
export type AuthContext = z.infer<typeof authContextSchema>;

export const loginRequestSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
  /**
   * When set, the server also mints an API token with this name and returns it —
   * how CLI/runtime clients get a durable bearer token without a cookie jar.
   */
  tokenName: z.string().min(1).optional(),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const createUserRequestSchema = z.object({
  email: z.email(),
  name: z.string().min(1),
  password: z.string().min(8),
  roles: z.array(z.string()).optional(),
});
export type CreateUserRequest = z.infer<typeof createUserRequestSchema>;

export const updateUserRequestSchema = z
  .object({
    name: z.string().min(1).optional(),
    status: userStatusSchema.optional(),
    roles: z.array(z.string()).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "at least one field required");
export type UpdateUserRequest = z.infer<typeof updateUserRequestSchema>;

export const userListResponseSchema = z.object({
  items: z.array(userSchema),
  nextCursor: z.string().nullable(),
});
export type UserListResponse = z.infer<typeof userListResponseSchema>;

// ---------- Roles ----------

export const roleSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  system: z.boolean(),
  permissions: z.array(z.string()),
});
export type Role = z.infer<typeof roleSchema>;

export const createRoleRequestSchema = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.string().min(1),
  description: z.string().optional(),
  permissions: z.array(permissionPatternSchema).min(1),
});
export type CreateRoleRequest = z.infer<typeof createRoleRequestSchema>;

export const updateRoleRequestSchema = z
  .object({
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    permissions: z.array(permissionPatternSchema).min(1).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "at least one field required");
export type UpdateRoleRequest = z.infer<typeof updateRoleRequestSchema>;

// ---------- API tokens ----------

export const apiTokenSchema = z.object({
  id: z.string(),
  name: z.string(),
  scopes: z.array(z.string()),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime().nullable(),
  lastUsedAt: z.iso.datetime().nullable(),
});
export type ApiToken = z.infer<typeof apiTokenSchema>;

export const createApiTokenRequestSchema = z.object({
  name: z.string().min(1),
  /** Exact permissions; empty/omitted = full power of the owner. */
  scopes: z.array(permissionSchema).optional(),
  expiresInDays: z.number().int().positive().max(3650).optional(),
});
export type CreateApiTokenRequest = z.infer<typeof createApiTokenRequestSchema>;

export const createdApiTokenSchema = z.object({
  /** Plaintext token — shown exactly once at creation. */
  token: z.string(),
  record: apiTokenSchema,
});
export type CreatedApiToken = z.infer<typeof createdApiTokenSchema>;

export const loginResponseSchema = authContextSchema.extend({
  apiToken: createdApiTokenSchema.optional(),
});
export type LoginResponse = z.infer<typeof loginResponseSchema>;
