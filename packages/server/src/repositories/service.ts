import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import {
  REPOSITORY_DEFAULT_USERNAMES,
  type CreateRepositoryRequest, type DiscoverRepositoryBranchesRequest, type RemoteBranchesResponse,
  type Repository, type RepositoryBranch, type RepositoryProvider, type RepositoryRunBranch, type RepositorySyncResponse,
  type RepositorySyncStatus, type SetRepositoryBranchesRequest, type UpdateRepositoryRequest,
} from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { isUniqueViolation } from "../db/errors.js";
import {
  repositories, repositoryBranches, secrets,
  type RepositoryBranchRow, type RepositoryRow,
} from "../db/schema/index.js";
import { emit } from "../events/repository.js";
import { resolveSecretValue } from "../secrets/service.js";
import type { SecretCipher } from "../secrets/crypto.js";
import {
  GitSyncError, listCachedRunBranches, listRemoteBranches, removeRepositoryCache, syncRepositoryCache,
  type GitAuth,
} from "./cache.js";

/** Repository scope is always one project inside an organization. */
export interface RepositoryOwner {
  orgId: string;
  projectId: string;
}

function scopeWhere(owner: RepositoryOwner) {
  return and(eq(repositories.orgId, owner.orgId), eq(repositories.projectId, owner.projectId));
}

function oneRepository(id: string, owner: RepositoryOwner) {
  return and(eq(repositories.id, id), scopeWhere(owner));
}

function toBranch(row: RepositoryBranchRow): RepositoryBranch {
  return {
    id: row.id,
    repositoryId: row.repositoryId,
    name: row.name,
    isDefault: row.isDefault,
    lastCommitSha: row.lastCommitSha,
    lastSyncedAt: row.lastSyncedAt,
    syncStatus: row.syncStatus as RepositorySyncStatus,
    syncError: row.syncError,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function sortBranches(rows: RepositoryBranchRow[]): RepositoryBranchRow[] {
  return [...rows].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
}

function toRepository(
  row: RepositoryRow,
  branchRows: RepositoryBranchRow[],
  runBranches: RepositoryRunBranch[] = [],
): Repository {
  return {
    id: row.id,
    orgId: row.orgId,
    projectId: row.projectId,
    name: row.name,
    description: row.description,
    provider: row.provider as RepositoryProvider,
    url: row.url,
    authUsername: row.authUsername,
    secretId: row.secretId,
    defaultBranch: row.defaultBranch,
    branches: sortBranches(branchRows).map(toBranch),
    runBranches,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function findRepositoryRow(db: Db, owner: RepositoryOwner, repositoryId: string): Promise<RepositoryRow | undefined> {
  const [row] = await db.select().from(repositories).where(oneRepository(repositoryId, owner));
  return row;
}

async function branchesOf(db: Db, repositoryId: string): Promise<RepositoryBranchRow[]> {
  return db.select().from(repositoryBranches).where(eq(repositoryBranches.repositoryId, repositoryId));
}

async function repositoryWithBranches(
  db: Db,
  cacheDir: string,
  owner: RepositoryOwner,
  repositoryId: string,
): Promise<Repository> {
  const row = await findRepositoryRow(db, owner, repositoryId);
  if (row === undefined) throw new AuthError(404, "Repository not found.");
  return toRepository(row, await branchesOf(db, row.id), await listCachedRunBranches(cacheDir, row.id));
}

/** Verifies a secret reference belongs to this project or its organization (without decrypting). */
async function ensureSecretReference(db: Db, owner: RepositoryOwner, secretId: string): Promise<void> {
  const [secret] = await db.select({ id: secrets.id }).from(secrets).where(and(
    eq(secrets.id, secretId),
    eq(secrets.orgId, owner.orgId),
    or(isNull(secrets.projectId), eq(secrets.projectId, owner.projectId)),
  ));
  if (secret === undefined) throw new AuthError(400, "Secret not found in this project or organization.");
}

export async function resolveAuth(
  db: Db,
  cipher: SecretCipher,
  owner: RepositoryOwner,
  provider: RepositoryProvider,
  secretId: string | null,
  authUsername: string | null,
): Promise<GitAuth | null> {
  if (secretId === null) return null;
  await ensureSecretReference(db, owner, secretId);
  let resolved;
  try {
    resolved = await resolveSecretValue(db, cipher, {
      orgId: owner.orgId, projectId: owner.projectId, secretId,
    });
  } catch (err) {
    throw new AuthError(400, `Could not load the repository credential: ${err instanceof Error ? err.message : "secret unavailable"}`);
  }
  const username = authUsername?.trim() || REPOSITORY_DEFAULT_USERNAMES[provider] || "git";
  return { username, password: resolved.value };
}

export async function listRepositories(db: Db, cacheDir: string, owner: RepositoryOwner): Promise<Repository[]> {
  const rows = await db.select().from(repositories).where(scopeWhere(owner))
    .orderBy(asc(repositories.name), asc(repositories.id));
  if (rows.length === 0) return [];
  const branches = await db.select().from(repositoryBranches)
    .where(inArray(repositoryBranches.repositoryId, rows.map(row => row.id)));
  const byRepo = new Map<string, RepositoryBranchRow[]>();
  for (const branch of branches) {
    const list = byRepo.get(branch.repositoryId) ?? [];
    list.push(branch);
    byRepo.set(branch.repositoryId, list);
  }
  return Promise.all(rows.map(async row => toRepository(
    row,
    byRepo.get(row.id) ?? [],
    await listCachedRunBranches(cacheDir, row.id),
  )));
}

export async function getRepository(
  db: Db,
  cacheDir: string,
  owner: RepositoryOwner,
  repositoryId: string,
): Promise<Repository> {
  return repositoryWithBranches(db, cacheDir, owner, repositoryId);
}

export async function discoverRemoteBranches(
  db: Db,
  cipher: SecretCipher,
  cacheDir: string,
  owner: RepositoryOwner,
  input: DiscoverRepositoryBranchesRequest,
): Promise<RemoteBranchesResponse> {
  const provider = input.provider as RepositoryProvider;
  const auth = await resolveAuth(db, cipher, owner, provider, input.secretId ?? null, input.authUsername ?? null);
  try {
    return await listRemoteBranches({ cacheDir, url: input.url, auth });
  } catch (err) {
    if (err instanceof GitSyncError) throw new AuthError(502, err.message);
    throw err;
  }
}

export async function remoteBranchesForRepository(
  db: Db,
  cipher: SecretCipher,
  cacheDir: string,
  owner: RepositoryOwner,
  repositoryId: string,
): Promise<RemoteBranchesResponse> {
  const row = await findRepositoryRow(db, owner, repositoryId);
  if (row === undefined) throw new AuthError(404, "Repository not found.");
  const auth = await resolveAuth(db, cipher, owner, row.provider as RepositoryProvider, row.secretId, row.authUsername);
  try {
    return await listRemoteBranches({ cacheDir, url: row.url, auth });
  } catch (err) {
    if (err instanceof GitSyncError) throw new AuthError(502, err.message);
    throw err;
  }
}

export async function createRepository(
  db: Db,
  cipher: SecretCipher,
  cacheDir: string,
  owner: RepositoryOwner,
  actorId: string,
  input: CreateRepositoryRequest,
): Promise<Repository> {
  const secretId = input.secretId ?? null;
  if (secretId !== null) await ensureSecretReference(db, owner, secretId);
  const now = new Date().toISOString();
  let created: RepositoryRow;
  try {
    created = await db.transaction(async (tx) => {
      const [row] = await tx.insert(repositories).values({
        id: randomUUID(),
        orgId: owner.orgId,
        projectId: owner.projectId,
        name: input.name,
        description: input.description ?? "",
        provider: input.provider,
        url: input.url,
        authUsername: input.authUsername?.trim() || null,
        secretId,
        defaultBranch: input.defaultBranch,
        createdBy: actorId,
        updatedBy: actorId,
        createdAt: now,
        updatedAt: now,
      }).returning();
      if (row === undefined) throw new Error("Repository insert returned no row.");
      await tx.insert(repositoryBranches).values({
        id: randomUUID(),
        repositoryId: row.id,
        name: input.defaultBranch,
        isDefault: true,
        lastCommitSha: null,
        lastSyncedAt: null,
        syncStatus: "pending",
        syncError: null,
        createdAt: now,
        updatedAt: now,
      });
      await emit(tx, {
        entityType: "repo",
        entityId: row.id,
        type: "repo.created",
        payload: {
          projectId: row.projectId, name: row.name, provider: row.provider, url: row.url,
          defaultBranch: row.defaultBranch,
        },
      });
      return row;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AuthError(409, "A repository with that name already exists in this project.");
    throw err;
  }
  // First sync runs immediately so the connector is usable as soon as it is saved; a remote
  // failure is recorded on the branch rows rather than losing the connector config.
  await syncRepository(db, cipher, cacheDir, owner, created.id).catch(() => undefined);
  return repositoryWithBranches(db, cacheDir, owner, created.id);
}

export async function updateRepository(
  db: Db,
  cipher: SecretCipher,
  cacheDir: string,
  owner: RepositoryOwner,
  actorId: string,
  repositoryId: string,
  input: UpdateRepositoryRequest,
): Promise<Repository> {
  if (input.secretId !== undefined && input.secretId !== null)
    await ensureSecretReference(db, owner, input.secretId);
  const now = new Date().toISOString();
  const needsSync = input.url !== undefined || input.provider !== undefined
    || input.authUsername !== undefined || input.secretId !== undefined || input.defaultBranch !== undefined;
  try {
    await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(repositories).where(oneRepository(repositoryId, owner)).for("update");
      if (existing === undefined) throw new AuthError(404, "Repository not found.");
      const [updated] = await tx.update(repositories).set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.provider !== undefined ? { provider: input.provider } : {}),
        ...(input.url !== undefined ? { url: input.url } : {}),
        ...(input.authUsername !== undefined ? { authUsername: input.authUsername === null ? null : input.authUsername.trim() || null } : {}),
        ...(input.secretId !== undefined ? { secretId: input.secretId } : {}),
        ...(input.defaultBranch !== undefined ? { defaultBranch: input.defaultBranch } : {}),
        updatedBy: actorId,
        updatedAt: now,
      }).where(eq(repositories.id, existing.id)).returning();
      if (updated === undefined) throw new Error("Repository update returned no row.");

      if (input.defaultBranch !== undefined && input.defaultBranch !== existing.defaultBranch) {
        // The new default is always tracked; any previously tracked branches remain selected.
        const rows = await tx.select().from(repositoryBranches).where(eq(repositoryBranches.repositoryId, existing.id));
        const existingTarget = rows.find(row => row.name === input.defaultBranch);
        await tx.update(repositoryBranches).set({ isDefault: false, updatedAt: now })
          .where(eq(repositoryBranches.repositoryId, existing.id));
        if (existingTarget !== undefined) {
          await tx.update(repositoryBranches).set({ isDefault: true, updatedAt: now })
            .where(eq(repositoryBranches.id, existingTarget.id));
        } else {
          await tx.insert(repositoryBranches).values({
            id: randomUUID(), repositoryId: existing.id, name: input.defaultBranch, isDefault: true,
            lastCommitSha: null, lastSyncedAt: null, syncStatus: "pending", syncError: null,
            createdAt: now, updatedAt: now,
          });
        }
      }
      await emit(tx, {
        entityType: "repo",
        entityId: existing.id,
        type: "repo.updated",
        payload: { projectId: existing.projectId, fields: Object.keys(input) },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AuthError(409, "A repository with that name already exists in this project.");
    throw err;
  }
  if (needsSync) await syncRepository(db, cipher, cacheDir, owner, repositoryId).catch(() => undefined);
  return repositoryWithBranches(db, cacheDir, owner, repositoryId);
}

export async function setRepositoryBranches(
  db: Db,
  cipher: SecretCipher,
  cacheDir: string,
  owner: RepositoryOwner,
  actorId: string,
  repositoryId: string,
  input: SetRepositoryBranchesRequest,
): Promise<Repository> {
  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    const [repo] = await tx.select().from(repositories).where(oneRepository(repositoryId, owner)).for("update");
    if (repo === undefined) throw new AuthError(404, "Repository not found.");
    if (!input.branches.includes(repo.defaultBranch))
      throw new AuthError(400, `The default branch “${repo.defaultBranch}” must stay selected. Change the default branch first.`);
    const existing = await tx.select().from(repositoryBranches).where(eq(repositoryBranches.repositoryId, repo.id));
    const existingByName = new Map(existing.map(row => [row.name, row]));
    const wanted = new Set(input.branches);
    for (const row of existing) {
      if (!wanted.has(row.name)) await tx.delete(repositoryBranches).where(eq(repositoryBranches.id, row.id));
      else if (row.isDefault !== (row.name === repo.defaultBranch)) {
        await tx.update(repositoryBranches).set({ isDefault: row.name === repo.defaultBranch, updatedAt: now })
          .where(eq(repositoryBranches.id, row.id));
      }
    }
    for (const name of input.branches) {
      if (existingByName.has(name)) continue;
      await tx.insert(repositoryBranches).values({
        id: randomUUID(), repositoryId: repo.id, name, isDefault: name === repo.defaultBranch,
        lastCommitSha: null, lastSyncedAt: null, syncStatus: "pending", syncError: null,
        createdAt: now, updatedAt: now,
      });
    }
    await tx.update(repositories).set({ updatedBy: actorId, updatedAt: now }).where(eq(repositories.id, repo.id));
    await emit(tx, {
      entityType: "repo",
      entityId: repo.id,
      type: "repo.branches_updated",
      payload: { projectId: repo.projectId, branches: input.branches },
    });
  });
  await syncRepository(db, cipher, cacheDir, owner, repositoryId).catch(() => undefined);
  return repositoryWithBranches(db, cacheDir, owner, repositoryId);
}

export async function deleteRepository(
  db: Db,
  cacheDir: string,
  owner: RepositoryOwner,
  repositoryId: string,
): Promise<{ status: "ok" }> {
  await db.transaction(async (tx) => {
    const [deleted] = await tx.delete(repositories).where(oneRepository(repositoryId, owner)).returning();
    if (deleted === undefined) throw new AuthError(404, "Repository not found.");
    await emit(tx, {
      entityType: "repo",
      entityId: deleted.id,
      type: "repo.deleted",
      payload: { projectId: deleted.projectId, name: deleted.name },
    });
  });
  await removeRepositoryCache(cacheDir, repositoryId).catch(() => undefined);
  return { status: "ok" as const };
}

const syncLocks = new Map<string, Promise<unknown>>();

async function withSyncLock<T>(repositoryId: string, task: () => Promise<T>): Promise<T> {
  const previous = syncLocks.get(repositoryId) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(task);
  syncLocks.set(repositoryId, run);
  try {
    return await run;
  } finally {
    if (syncLocks.get(repositoryId) === run) syncLocks.delete(repositoryId);
  }
}

async function persistBranchResults(
  db: Db,
  repo: RepositoryRow,
  rows: RepositoryBranchRow[],
  results: Map<string, { status: "synced" | "error"; commitSha: string | null; error: string | null; missing?: boolean }>,
  now: string,
  fatalError: string | null,
): Promise<void> {
  await db.transaction(async (tx) => {
    const changes: { name: string; commitSha: string | null; status: string }[] = [];
    for (const row of rows) {
      const result = results.get(row.name) ?? {
        status: "error" as const, commitSha: null, error: fatalError ?? "Sync did not run.",
      };
      const nextCommit = result.status === "synced" ? result.commitSha : (result.missing === true ? null : row.lastCommitSha);
      const nextSyncedAt = result.status === "synced" ? now : (result.missing === true ? null : row.lastSyncedAt);
      const nextStatus: RepositorySyncStatus = result.status;
      const nextError = result.status === "synced" ? null : (result.error ?? "Sync failed.");
      await tx.update(repositoryBranches).set({
        lastCommitSha: nextCommit,
        lastSyncedAt: nextSyncedAt,
        syncStatus: nextStatus,
        syncError: nextError,
        updatedAt: now,
      }).where(eq(repositoryBranches.id, row.id));
      if (row.lastCommitSha !== nextCommit || row.syncStatus !== nextStatus || row.syncError !== nextError) {
        changes.push({ name: row.name, commitSha: nextCommit, status: nextStatus });
      }
    }
    if (changes.length > 0) {
      await emit(tx, {
        entityType: "repo",
        entityId: repo.id,
        type: "repo.synced",
        payload: {
          projectId: repo.projectId, repositoryId: repo.id, defaultBranch: repo.defaultBranch,
          branches: changes, ...(fatalError !== null ? { error: fatalError } : {}),
        },
      });
    }
  });
}

async function doSync(
  db: Db,
  cipher: SecretCipher,
  cacheDir: string,
  owner: RepositoryOwner,
  repositoryId: string,
): Promise<RepositorySyncResponse> {
  const repo = await findRepositoryRow(db, owner, repositoryId);
  if (repo === undefined) throw new AuthError(404, "Repository not found.");
  const rows = sortBranches(await branchesOf(db, repo.id));
  const now = new Date().toISOString();
  if (rows.length === 0) {
    return { repository: toRepository(repo, [], await listCachedRunBranches(cacheDir, repo.id)), error: "No branches are tracked for this repository." };
  }

  let auth: GitAuth | null = null;
  try {
    auth = await resolveAuth(db, cipher, owner, repo.provider as RepositoryProvider, repo.secretId, repo.authUsername);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not load the repository credential.";
    const results = new Map(rows.map(row => [row.name, {
      status: "error" as const, commitSha: null, error: message,
    }]));
    await persistBranchResults(db, repo, rows, results, now, message);
    return { repository: await repositoryWithBranches(db, cacheDir, owner, repo.id), error: message };
  }

  let cacheResult;
  try {
    cacheResult = await syncRepositoryCache({
      cacheDir,
      repositoryId: repo.id,
      url: repo.url,
      auth,
      branches: rows.map(row => row.name),
      defaultBranch: repo.defaultBranch,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Repository sync failed.";
    const results = new Map(rows.map(row => [row.name, {
      status: "error" as const, commitSha: null, error: message,
    }]));
    await persistBranchResults(db, repo, rows, results, now, message);
    return { repository: await repositoryWithBranches(db, cacheDir, owner, repo.id), error: message };
  }

  const results = new Map(cacheResult.branches.map(branch => [branch.name, branch]));
  await persistBranchResults(db, repo, rows, results, now, cacheResult.error);
  const firstError = cacheResult.error ?? cacheResult.branches.find(branch => branch.error !== null)?.error ?? null;
  return { repository: await repositoryWithBranches(db, cacheDir, owner, repo.id), error: firstError };
}

/** Refreshes one repository's cached tracked branches; serialized per repository. */
export async function syncRepository(
  db: Db,
  cipher: SecretCipher,
  cacheDir: string,
  owner: RepositoryOwner,
  repositoryId: string,
): Promise<RepositorySyncResponse> {
  return withSyncLock(repositoryId, () => doSync(db, cipher, cacheDir, owner, repositoryId));
}
