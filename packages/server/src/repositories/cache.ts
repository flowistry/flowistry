import { execFile } from "node:child_process";
import { access, chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { RUNNER_RUN_BRANCH_NAMESPACE, type RepositoryRunBranch } from "@flowistry/core";

const ASKPASS_NAME = ".git-askpass.sh";
const ASKPASS_SCRIPT = `#!/bin/sh
case "$1" in
  *Username*) printf '%s\\n' "$FLOWISTRY_GIT_USERNAME" ;;
  *Password*) printf '%s\\n' "$FLOWISTRY_GIT_PASSWORD" ;;
esac
`;

export interface GitAuth {
  username: string;
  password: string;
}

export interface GitRunOptions {
  cacheDir: string;
  auth?: GitAuth | null | undefined;
  timeoutMs?: number | undefined;
  maxBuffer?: number | undefined;
}

export class GitSyncError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GitSyncError";
  }
}

function sanitizeGitMessage(raw: string): string {
  const text = raw
    .replace(/(https?:\/\/)[^@\s/]+@/g, "$1")
    .replace(/\u001b\[[0-9;]*m/g, "")
    .trim();
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const picked = lines.slice(-3).join(" ");
  return (picked === "" ? "git command failed" : picked).slice(0, 600);
}

function gitEnv(cacheDir: string, auth: GitAuth | null | undefined): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_OPTIONAL_LOCKS: "0",
    GIT_ASKPASS: join(cacheDir, ASKPASS_NAME),
    LC_ALL: "C",
  };
  // Never inherit stale credentials from the parent process; only the current call's auth is set.
  env.FLOWISTRY_GIT_USERNAME = auth?.username ?? "";
  env.FLOWISTRY_GIT_PASSWORD = auth?.password ?? "";
  return env;
}

export function runGit(args: string[], options: GitRunOptions): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile("git", args, {
      env: gitEnv(options.cacheDir, options.auth),
      timeout: options.timeoutMs ?? 30_000,
      maxBuffer: options.maxBuffer ?? 8 * 1024 * 1024,
      encoding: "utf8",
      windowsHide: true,
    }, (err, stdout, stderr) => {
      if (err !== null) {
        const detail = typeof stderr === "string" && stderr.trim() !== "" ? stderr : err.message;
        reject(new GitSyncError(sanitizeGitMessage(detail)));
        return;
      }
      resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

/** Creates the cache root and a reusable askpass helper that reads credentials from the child env. */
export async function prepareRepositoryCache(cacheDir: string): Promise<void> {
  await mkdir(cacheDir, { recursive: true, mode: 0o700 });
  await chmod(cacheDir, 0o700).catch(() => undefined);
  const scriptPath = join(cacheDir, ASKPASS_NAME);
  await writeFile(scriptPath, ASKPASS_SCRIPT, { encoding: "utf8", mode: 0o700 });
  await chmod(scriptPath, 0o700).catch(() => undefined);
}

export function repositoryMirrorPath(cacheDir: string, repositoryId: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(repositoryId)) throw new GitSyncError("Invalid repository id for cache path.");
  return join(cacheDir, `${repositoryId}.git`);
}

export async function removeRepositoryCache(cacheDir: string, repositoryId: string): Promise<void> {
  await rm(repositoryMirrorPath(cacheDir, repositoryId), { recursive: true, force: true });
}

const RUN_BRANCH_PREFIX = `${RUNNER_RUN_BRANCH_NAMESPACE}/`;

const PUSH_HOOK = `#!/bin/sh
prefix="\${FLOWISTRY_PUSH_REF_PREFIX:-}"
if [ -z "$prefix" ]; then
  echo "Refusing push: repository cache pushes require an active run lease." >&2
  exit 1
fi
while read old new ref; do
  case "$ref" in
    "$prefix"*) ;;
    *)
      echo "Refusing to update $ref: only refs under $prefix may be pushed." >&2
      exit 1
      ;;
  esac
done
exit 0
`;

/** Installs the pre-receive guard and enables smart-HTTP receive-pack on one bare mirror. */
export async function ensureRepositoryPushHook(cacheDir: string, repositoryId: string): Promise<string> {
  const mirror = repositoryMirrorPath(cacheDir, repositoryId);
  try {
    await access(mirror);
  } catch {
    throw new GitSyncError("The local repository cache is missing. Run Sync now in Project → Repos.");
  }
  const hooksDir = join(mirror, "hooks");
  await mkdir(hooksDir, { recursive: true });
  const hookPath = join(hooksDir, "pre-receive");
  await writeFile(hookPath, PUSH_HOOK, { encoding: "utf8", mode: 0o755 });
  await chmod(hookPath, 0o755).catch(() => undefined);
  try {
    const current = await runGit([gitDir(mirror), "config", "--get", "http.receivepack"], { cacheDir, timeoutMs: 10_000 });
    if (current.stdout.trim() !== "true") {
      await runGit([gitDir(mirror), "config", "http.receivepack", "true"], { cacheDir, timeoutMs: 10_000 });
    }
  } catch {
    await runGit([gitDir(mirror), "config", "http.receivepack", "true"], { cacheDir, timeoutMs: 10_000 });
  }
  return mirror;
}

/** Lists run-pushed branches kept under the reserved namespace in one repository mirror. */
export async function listCachedRunBranches(cacheDir: string, repositoryId: string): Promise<RepositoryRunBranch[]> {
  let mirror: string;
  try {
    mirror = repositoryMirrorPath(cacheDir, repositoryId);
    await access(mirror);
  } catch {
    return [];
  }
  try {
    const { stdout } = await runGit([
      gitDir(mirror), "for-each-ref",
      "--format=%(refname)%09%(objectname)%09%(committerdate:iso-strict)%09%(subject)",
      `refs/heads/${RUNNER_RUN_BRANCH_NAMESPACE}`,
    ], { cacheDir, timeoutMs: 15_000 });
    const branches: RepositoryRunBranch[] = [];
    for (const line of stdout.split(/\r?\n/)) {
      if (line.trim() === "") continue;
      const [fullRef, commitSha, committedAt, ...subjectParts] = line.split("\t");
      if (fullRef === undefined || commitSha === undefined) continue;
      if (!fullRef.startsWith(`refs/heads/${RUN_BRANCH_PREFIX}`)) continue;
      const rest = fullRef.slice(`refs/heads/${RUN_BRANCH_PREFIX}`.length);
      const slash = rest.indexOf("/");
      if (slash <= 0 || slash === rest.length - 1) continue;
      const runId = rest.slice(0, slash);
      const name = rest.slice(slash + 1);
      branches.push({
        ref: `${RUN_BRANCH_PREFIX}${runId}/${name}`,
        name,
        runId,
        commitSha,
        committedAt: committedAt !== undefined && committedAt !== "" ? committedAt : null,
      });
    }
    return branches.sort((a, b) =>
      (b.committedAt ?? "").localeCompare(a.committedAt ?? "") || a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/** Resolves the exact commit for a branch in a bare mirror; used to pin a run's base snapshot. */
export async function mirrorBranchCommit(cacheDir: string, repositoryId: string, branch: string): Promise<string> {
  const mirror = repositoryMirrorPath(cacheDir, repositoryId);
  try {
    await access(mirror);
  } catch {
    throw new GitSyncError("The local repository cache is missing. Run Sync now in Project → Repos.");
  }
  try {
    const { stdout } = await runGit(
      [gitDir(mirror), "rev-parse", "--verify", `refs/heads/${branch}^{commit}`],
      { cacheDir, timeoutMs: 15_000 },
    );
    const sha = stdout.trim();
    if (sha === "") throw new Error("missing commit");
    return sha;
  } catch {
    throw new GitSyncError(`Branch “${branch}” is not available in the local repository cache. Run Sync and try again.`);
  }
}

/** Pushes one validated cache ref from the mirror to its real upstream remote using stored auth. */
export async function pushMirrorBranchToRemote(input: {
  cacheDir: string;
  repositoryId: string;
  url: string;
  auth?: GitAuth | null | undefined;
  localRef: string;
  branch: string;
}): Promise<{ commitSha: string; output: string }> {
  await prepareRepositoryCache(input.cacheDir);
  const mirror = repositoryMirrorPath(input.cacheDir, input.repositoryId);
  try {
    await access(mirror);
  } catch {
    throw new GitSyncError("The local repository cache is missing. Run Sync now in Project → Repos.");
  }
  let commitSha: string;
  try {
    const { stdout } = await runGit(
      [gitDir(mirror), "rev-parse", "--verify", `${input.localRef}^{commit}`],
      { cacheDir: input.cacheDir, timeoutMs: 15_000 },
    );
    commitSha = stdout.trim();
  } catch {
    throw new GitSyncError("The pushed cache branch is not available in the local repository cache.");
  }
  const { stdout } = await runGit(
    [gitDir(mirror), "push", "--porcelain", input.url, `${input.localRef}:refs/heads/${input.branch}`],
    { cacheDir: input.cacheDir, auth: input.auth, timeoutMs: 120_000, maxBuffer: 16 * 1024 * 1024 },
  );
  return { commitSha, output: stdout.trim().slice(0, 4000) };
}

function gitDir(mirror: string): string {
  return `--git-dir=${mirror}`;
}

async function ensureBareMirror(cacheDir: string, mirror: string, url: string): Promise<void> {
  await prepareRepositoryCache(cacheDir);
  let bare = false;
  try {
    const { stdout } = await runGit([gitDir(mirror), "rev-parse", "--is-bare-repository"], { cacheDir, timeoutMs: 10_000 });
    bare = stdout.trim() === "true";
  } catch {
    bare = false;
  }
  if (!bare) {
    await rm(mirror, { recursive: true, force: true });
    await mkdir(dirname(mirror), { recursive: true });
    await runGit(["init", "--bare", mirror], { cacheDir, timeoutMs: 30_000 });
  }
  let existingUrl: string | null = null;
  try {
    const { stdout } = await runGit([gitDir(mirror), "remote", "get-url", "origin"], { cacheDir, timeoutMs: 10_000 });
    existingUrl = stdout.trim();
  } catch {
    existingUrl = null;
  }
  if (existingUrl === null) await runGit([gitDir(mirror), "remote", "add", "origin", url], { cacheDir, timeoutMs: 10_000 });
  else if (existingUrl !== url) await runGit([gitDir(mirror), "remote", "set-url", "origin", url], { cacheDir, timeoutMs: 10_000 });
}

export interface RemoteBranchesInput {
  cacheDir: string;
  url: string;
  auth?: GitAuth | null | undefined;
}

export interface RemoteBranchesResult {
  branches: string[];
  defaultBranch: string | null;
}

/** Lists remote branches and reads the remote HEAD symref; uses auth only when supplied. */
export async function listRemoteBranches(input: RemoteBranchesInput): Promise<RemoteBranchesResult> {
  await prepareRepositoryCache(input.cacheDir);
  const { stdout } = await runGit(
    ["ls-remote", "--symref", input.url, "HEAD", "refs/heads/*"],
    { cacheDir: input.cacheDir, auth: input.auth, timeoutMs: 45_000, maxBuffer: 16 * 1024 * 1024 },
  );
  const branches = new Set<string>();
  let symref: string | null = null;
  for (const rawLine of stdout.split(/\r?\n/)) {
    if (rawLine.trim() === "") continue;
    const [left, ref] = rawLine.split("\t");
    if (left === undefined || ref === undefined) continue;
    if (left.startsWith("ref: refs/heads/") && ref === "HEAD") {
      symref = left.slice("ref: refs/heads/".length).trim();
      continue;
    }
    if (ref.startsWith("refs/heads/")) branches.add(ref.slice("refs/heads/".length));
  }
  const sorted = [...branches].sort((a, b) => a.localeCompare(b));
  const fallback = sorted.includes("main") ? "main" : sorted.includes("master") ? "master" : (sorted[0] ?? null);
  return {
    branches: sorted,
    defaultBranch: symref !== null && branches.has(symref) ? symref : fallback,
  };
}

export interface CacheSyncInput {
  cacheDir: string;
  repositoryId: string;
  url: string;
  auth?: GitAuth | null | undefined;
  branches: readonly string[];
  defaultBranch: string;
}

export interface CacheBranchResult {
  name: string;
  status: "synced" | "error";
  commitSha: string | null;
  error: string | null;
  /** True when the branch itself is absent from the remote (distinct from a transient fetch error). */
  missing?: boolean;
}

export interface CacheSyncResult {
  branches: CacheBranchResult[];
  /** Fatal error applying to the whole remote, if any. */
  error: string | null;
}

function allError(branches: readonly string[], message: string, missing = false): CacheSyncResult {
  return {
    error: message,
    branches: branches.map(name => ({
      name, status: "error", commitSha: null, error: message, ...(missing ? { missing: true } : {}),
    })),
  };
}

async function deleteLocalRef(cacheDir: string, mirror: string, ref: string): Promise<void> {
  try { await runGit([gitDir(mirror), "update-ref", "-d", ref], { cacheDir, timeoutMs: 10_000 }); }
  catch { /* ref already absent */ }
}

async function localBranchHeads(cacheDir: string, mirror: string): Promise<string[]> {
  try {
    const { stdout } = await runGit(
      [gitDir(mirror), "for-each-ref", "--format=%(refname:short)", "refs/heads"],
      { cacheDir, timeoutMs: 15_000 },
    );
    return stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Fetches the tracked branches into a bare mirror under `<cacheDir>/<repositoryId>.git`.
 * Credentials exist only in the child process environment for the Git commands; they are never
 * written into the mirror config, paths or returned errors. All failures are reported per branch
 * so the caller can persist status without marking unrelated branches bad.
 */
export async function syncRepositoryCache(input: CacheSyncInput): Promise<CacheSyncResult> {
  const branches = [...new Set(input.branches)];
  if (branches.some(name => name.startsWith("flowistry/tickets/"))) return allError(branches, "Reserved ticket branch namespace.");
  let mirror: string;
  try {
    mirror = repositoryMirrorPath(input.cacheDir, input.repositoryId);
    await ensureBareMirror(input.cacheDir, mirror, input.url);
  } catch (err) {
    return allError(branches, err instanceof Error ? err.message : "Could not prepare the repository cache.");
  }

  let remote: RemoteBranchesResult;
  try {
    remote = await listRemoteBranches({ cacheDir: input.cacheDir, url: input.url, auth: input.auth });
  } catch (err) {
    return allError(branches, err instanceof Error ? err.message : "Could not reach the repository remote.");
  }
  const remoteSet = new Set(remote.branches);
  const present = branches.filter(name => remoteSet.has(name));
  const missing = branches.filter(name => !remoteSet.has(name));

  // Remove cached upstream refs that are no longer tracked or no longer exist remotely, but never
  // touch branches pushed by runs into the reserved Flowistry namespace.
  const keep = new Set(present);
  for (const localName of await localBranchHeads(input.cacheDir, mirror)) {
    if (localName.startsWith(RUN_BRANCH_PREFIX) || localName.startsWith("flowistry/tickets/")) continue;
    if (!keep.has(localName)) await deleteLocalRef(input.cacheDir, mirror, `refs/heads/${localName}`);
  }

  let fetchError: string | null = null;
  if (present.length > 0) {
    try {
      await runGit([
        gitDir(mirror), "fetch", "--no-tags", "--prune", "origin",
        ...present.map(name => `+refs/heads/${name}:refs/heads/${name}`),
      ], {
        cacheDir: input.cacheDir, auth: input.auth, timeoutMs: 120_000, maxBuffer: 16 * 1024 * 1024,
      });
    } catch (err) {
      fetchError = err instanceof Error ? err.message : "Could not fetch branches from the remote.";
    }
  }

  if (present.includes(input.defaultBranch)) {
    try {
      await runGit([gitDir(mirror), "symbolic-ref", "HEAD", `refs/heads/${input.defaultBranch}`],
        { cacheDir: input.cacheDir, timeoutMs: 10_000 });
    } catch { /* HEAD is a convenience; branch refs still resolve directly */ }
  }

  const results: CacheBranchResult[] = [];
  for (const name of branches) {
    if (missing.includes(name)) {
      await deleteLocalRef(input.cacheDir, mirror, `refs/heads/${name}`);
      results.push({
        name, status: "error", commitSha: null,
        error: "Branch no longer exists on the remote.", missing: true,
      });
      continue;
    }
    if (fetchError !== null) {
      results.push({ name, status: "error", commitSha: null, error: fetchError });
      continue;
    }
    try {
      const { stdout } = await runGit([gitDir(mirror), "rev-parse", `refs/heads/${name}`],
        { cacheDir: input.cacheDir, timeoutMs: 10_000 });
      results.push({ name, status: "synced", commitSha: stdout.trim(), error: null });
    } catch (err) {
      results.push({
        name, status: "error", commitSha: null,
        error: err instanceof Error ? err.message : `Could not read cached branch ${name}.`,
      });
    }
  }
  return { branches: results, error: fetchError };
}
