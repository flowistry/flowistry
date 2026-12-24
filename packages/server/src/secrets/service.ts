import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNull, or } from "drizzle-orm";
import type {
  CreateSecretRequest,
  RotateSecretRequest,
  Secret,
  SecretKind,
  SecretVersion,
  UpdateSecretRequest,
} from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { isUniqueViolation } from "../db/errors.js";
import {
  repositories, secrets, secretVersions, type SecretRow, type SecretVersionRow,
} from "../db/schema/index.js";
import { emit } from "../events/repository.js";
import type { SecretCipher } from "./crypto.js";

/** Scope a request acts in: org-wide (`projectId` null) or one project. */
export interface SecretOwner {
  orgId: string;
  projectId: string | null;
}

function scopeCondition(owner: SecretOwner) {
  return and(
    eq(secrets.orgId, owner.orgId),
    owner.projectId === null ? isNull(secrets.projectId) : eq(secrets.projectId, owner.projectId),
  );
}

function oneSecret(id: string, owner: SecretOwner) {
  return and(eq(secrets.id, id), scopeCondition(owner));
}

function toSecret(row: SecretRow): Secret {
  return {
    id: row.id,
    orgId: row.orgId,
    projectId: row.projectId,
    name: row.name,
    kind: row.kind as SecretKind,
    description: row.description,
    valueHint: row.valueHint,
    version: row.currentVersion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    rotatedAt: row.rotatedAt,
  };
}

function toVersion(row: SecretVersionRow): SecretVersion {
  return {
    id: row.id,
    secretId: row.secretId,
    version: row.version,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    retiredAt: row.retiredAt,
  };
}

/** Last few characters for recognition only; short or multiline values reveal nothing. */
export function valueHint(value: string): string | null {
  if (value.length < 12 || /[\r\n]/.test(value)) return null;
  return `…${value.slice(-4)}`;
}

function conflictMessage(owner: SecretOwner): string {
  return owner.projectId === null
    ? "An organization secret with that name already exists."
    : "A project secret with that name already exists.";
}

function eventPayload(owner: SecretOwner, row: Pick<SecretRow, "name" | "kind" | "projectId">): Record<string, unknown> {
  return { orgId: owner.orgId, projectId: row.projectId, name: row.name, kind: row.kind };
}

export async function listSecrets(db: Db, owner: SecretOwner): Promise<Secret[]> {
  const rows = await db.select().from(secrets)
    .where(scopeCondition(owner))
    .orderBy(asc(secrets.name), asc(secrets.id));
  return rows.map(toSecret);
}

export async function createSecret(
  db: Db,
  cipher: SecretCipher,
  owner: SecretOwner,
  actorId: string,
  input: CreateSecretRequest,
): Promise<Secret> {
  const id = randomUUID();
  const now = new Date().toISOString();
  const sealed = cipher.encrypt(input.value, {
    secretId: id, version: 1, orgId: owner.orgId, projectId: owner.projectId,
  });
  try {
    return await db.transaction(async (tx) => {
      const [secret] = await tx.insert(secrets).values({
        id,
        orgId: owner.orgId,
        projectId: owner.projectId,
        name: input.name,
        description: input.description ?? "",
        kind: input.kind,
        currentVersion: 1,
        valueHint: valueHint(input.value),
        createdBy: actorId,
        updatedBy: actorId,
        createdAt: now,
        updatedAt: now,
        rotatedAt: null,
      }).returning();
      if (secret === undefined) throw new Error("Secret insert returned no row.");
      await tx.insert(secretVersions).values({
        secretId: id, version: 1, ...sealed, createdBy: actorId, createdAt: now, retiredAt: null,
      });
      await emit(tx, {
        entityType: "secret",
        entityId: id,
        type: "secret.created",
        payload: eventPayload(owner, secret),
      });
      return toSecret(secret);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AuthError(409, conflictMessage(owner));
    throw err;
  }
}

export async function updateSecret(
  db: Db,
  owner: SecretOwner,
  actorId: string,
  secretId: string,
  input: UpdateSecretRequest,
): Promise<Secret> {
  const now = new Date().toISOString();
  try {
    return await db.transaction(async (tx) => {
      const [secret] = await tx.update(secrets).set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.kind !== undefined ? { kind: input.kind } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        updatedBy: actorId,
        updatedAt: now,
      }).where(oneSecret(secretId, owner)).returning();
      if (secret === undefined) throw new AuthError(404, "Secret not found.");
      await emit(tx, {
        entityType: "secret",
        entityId: secret.id,
        type: "secret.updated",
        payload: { ...eventPayload(owner, secret), fields: Object.keys(input) },
      });
      return toSecret(secret);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AuthError(409, conflictMessage(owner));
    throw err;
  }
}

export async function rotateSecret(
  db: Db,
  cipher: SecretCipher,
  owner: SecretOwner,
  actorId: string,
  secretId: string,
  input: RotateSecretRequest,
): Promise<Secret> {
  const now = new Date().toISOString();
  return db.transaction(async (tx) => {
    // Lock the secret so two rotations cannot pick the same next version.
    const [existing] = await tx.select().from(secrets)
      .where(oneSecret(secretId, owner)).for("update");
    if (existing === undefined) throw new AuthError(404, "Secret not found.");
    const version = existing.currentVersion + 1;
    const sealed = cipher.encrypt(input.value, {
      secretId: existing.id, version, orgId: existing.orgId, projectId: existing.projectId,
    });
    await tx.update(secretVersions).set({ retiredAt: now })
      .where(and(eq(secretVersions.secretId, existing.id), isNull(secretVersions.retiredAt)));
    await tx.insert(secretVersions).values({
      secretId: existing.id, version, ...sealed, createdBy: actorId, createdAt: now, retiredAt: null,
    });
    const [updated] = await tx.update(secrets).set({
      currentVersion: version,
      valueHint: valueHint(input.value),
      updatedBy: actorId,
      updatedAt: now,
      rotatedAt: now,
    }).where(eq(secrets.id, existing.id)).returning();
    if (updated === undefined) throw new Error("Secret rotation returned no row.");
    await emit(tx, {
      entityType: "secret",
      entityId: existing.id,
      type: "secret.rotated",
      payload: { ...eventPayload(owner, updated), version },
    });
    return toSecret(updated);
  });
}

export async function deleteSecret(
  db: Db,
  owner: SecretOwner,
  secretId: string,
): Promise<{ status: "ok" }> {
  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: secrets.id }).from(secrets).where(oneSecret(secretId, owner));
    if (existing === undefined) throw new AuthError(404, "Secret not found.");
    const [inUse] = await tx.select({ name: repositories.name }).from(repositories)
      .where(eq(repositories.secretId, secretId)).limit(1);
    if (inUse !== undefined)
      throw new AuthError(409, `This secret is used by repository “${inUse.name}”. Change or remove that repository first.`);
    const [deleted] = await tx.delete(secrets).where(oneSecret(secretId, owner)).returning();
    if (deleted === undefined) throw new AuthError(404, "Secret not found.");
    await emit(tx, {
      entityType: "secret",
      entityId: deleted.id,
      type: "secret.deleted",
      payload: eventPayload(owner, deleted),
    });
    return { status: "ok" as const };
  });
}

export async function listSecretVersions(
  db: Db,
  owner: SecretOwner,
  secretId: string,
): Promise<SecretVersion[]> {
  const [secret] = await db.select({ id: secrets.id }).from(secrets).where(oneSecret(secretId, owner));
  if (secret === undefined) throw new AuthError(404, "Secret not found.");
  const rows = await db.select().from(secretVersions)
    .where(eq(secretVersions.secretId, secretId))
    .orderBy(desc(secretVersions.version));
  return rows.map(toVersion);
}

export interface ResolvedSecret {
  id: string;
  name: string;
  kind: SecretKind;
  projectId: string | null;
  version: number;
  value: string;
}

/**
 * Server-side resolution for integrations and workers. Never expose this over HTTP.
 * A project context can read its own secrets plus organization-wide ones; an org context can
 * read only org-wide secrets. Wrong-org and wrong-project IDs are simply not found.
 */
export async function resolveSecretValue(
  db: Db,
  cipher: SecretCipher,
  scope: { orgId: string; projectId?: string; secretId: string },
): Promise<ResolvedSecret> {
  const visibility = scope.projectId === undefined
    ? isNull(secrets.projectId)
    : or(isNull(secrets.projectId), eq(secrets.projectId, scope.projectId));
  const [row] = await db.select({ secret: secrets, version: secretVersions })
    .from(secrets)
    .innerJoin(secretVersions, and(
      eq(secretVersions.secretId, secrets.id),
      eq(secretVersions.version, secrets.currentVersion),
    ))
    .where(and(eq(secrets.orgId, scope.orgId), visibility, eq(secrets.id, scope.secretId)));
  if (row === undefined) throw new AuthError(404, "Secret not found.");
  const value = cipher.decrypt({
    valueCiphertext: row.version.valueCiphertext,
    valueIv: row.version.valueIv,
    valueTag: row.version.valueTag,
    wrappedDek: row.version.wrappedDek,
    wrappedDekIv: row.version.wrappedDekIv,
    wrappedDekTag: row.version.wrappedDekTag,
    kekId: row.version.kekId,
  }, {
    secretId: row.secret.id,
    version: row.version.version,
    orgId: row.secret.orgId,
    projectId: row.secret.projectId,
  });
  return {
    id: row.secret.id,
    name: row.secret.name,
    kind: row.secret.kind as SecretKind,
    projectId: row.secret.projectId,
    version: row.version.version,
    value,
  };
}
