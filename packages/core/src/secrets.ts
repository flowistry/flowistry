import { z } from "zod";

/**
 * Write-only secret storage contracts.
 *
 * A secret belongs to an organization, or to one project inside it. Values are stored
 * encrypted at rest and are never returned by the API: clients see metadata, a short
 * non-sensitive hint, and version history. A secret can be rotated without renaming it,
 * so references stay valid while the stored value changes.
 */

export const secretKinds = [
  "api_key",
  "token",
  "password",
  "connection_string",
  "private_key",
  "webhook_secret",
  "other",
] as const;
export type SecretKind = (typeof secretKinds)[number];

export const SECRET_KIND_LABELS: Record<SecretKind, string> = {
  api_key: "API key",
  token: "Access token",
  password: "Password",
  connection_string: "Connection string",
  private_key: "Private key",
  webhook_secret: "Webhook secret",
  other: "Other",
};

/** Lowercase, URL-safe handle used in audit logs and resolved by connections later. */
export const secretNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9._-]*$/, "lowercase letters, digits, dots, dashes and underscores");

/** Values are never trimmed: whitespace can be significant in tokens and private keys. */
export const secretValueSchema = z.string().min(1, "a value is required").max(32_768, "value is too long");

export const createSecretRequestSchema = z.object({
  name: secretNameSchema,
  kind: z.enum(secretKinds).default("other"),
  description: z.string().trim().max(500).optional(),
  value: secretValueSchema,
});
export type CreateSecretRequest = z.infer<typeof createSecretRequestSchema>;

export const updateSecretRequestSchema = z
  .object({
    name: secretNameSchema.optional(),
    kind: z.enum(secretKinds).optional(),
    description: z.string().trim().max(500).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "at least one field required");
export type UpdateSecretRequest = z.infer<typeof updateSecretRequestSchema>;

/** Rotation replaces the active value with a new version; the secret's identity stays put. */
export const rotateSecretRequestSchema = z.object({
  value: secretValueSchema,
});
export type RotateSecretRequest = z.infer<typeof rotateSecretRequestSchema>;

/** Safe metadata returned to clients. Ciphertext, IVs and tags never cross this boundary. */
export const secretSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  /** Null for an organization-wide secret; otherwise the owning project. */
  projectId: z.string().nullable(),
  name: z.string(),
  kind: z.enum(secretKinds),
  description: z.string(),
  /** Last characters for recognition, or null when the value is too short or multiline. */
  valueHint: z.string().nullable(),
  /** Active version number; increments on every rotation. */
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** When the active value was last replaced; null until the first rotation. */
  rotatedAt: z.iso.datetime().nullable(),
});
export type Secret = z.infer<typeof secretSchema>;

/** Audit-facing metadata for one stored version. No key material is exposed. */
export const secretVersionSchema = z.object({
  id: z.string(),
  secretId: z.string(),
  version: z.number().int().positive(),
  createdBy: z.string(),
  createdAt: z.iso.datetime(),
  retiredAt: z.iso.datetime().nullable(),
});
export type SecretVersion = z.infer<typeof secretVersionSchema>;
