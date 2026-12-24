import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { and, eq } from "drizzle-orm";
import {
  isValidBranchName, RUNNER_RUN_BRANCH_NAMESPACE,
  type RepositoryFileResponse, type RepositorySearchResponse, type RepositoryTreeEntry, type RepositoryTreeResponse,
} from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { repositories, repositoryBranches } from "../db/schema/index.js";
import { repositoryMirrorPath } from "./cache.js";
import type { RepositoryOwner } from "./service.js";

const TREE_PAGE_SIZE = 200;
const FILE_LIMIT_BYTES = 2 * 1024 * 1024;
const SEARCH_RESULT_LIMIT = 80;
const SEARCH_TEXT_LIMIT = 400;
const GIT_TIMEOUT_MS = 15_000;

interface CachedBranchContext {
  repository: string;
  branch: string;
  commitSha: string;
  mirror: string;
}

interface TreeEntry {
  mode: string;
  type: string;
  objectId: string;
  size: number | null;
  path: string;
  name: string;
}

class CodeGitError extends Error {
  constructor(
    message: string,
    readonly exitCode: number | null = null,
  ) {
    super(message);
    this.name = "CodeGitError";
  }
}

function clipError(raw: string): string {
  const text = raw.replace(/\u001b\[[0-9;]*m/g, "").trim();
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return (lines.slice(-2).join(" ") || "Git command failed.").slice(0, 500);
}

function runGit(mirror: string, args: string[], maxBuffer = 16 * 1024 * 1024): Promise<{ stdout: Buffer; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    execFile("git", [`--git-dir=${mirror}`, ...args], {
      env: {
        ...process.env,
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
        GIT_CONFIG_NOSYSTEM: "1",
        LC_ALL: "C",
      },
      timeout: GIT_TIMEOUT_MS,
      maxBuffer,
      encoding: "buffer",
      windowsHide: true,
    }, (err, stdout, stderr) => {
      const io = err as (NodeJS.ErrnoException & { killed?: boolean }) | null;
      const stderrText = Buffer.isBuffer(stderr) ? stderr.toString("utf8") : String(stderr ?? "");
      if (io !== null && typeof io.code === "number") {
        resolve({
          stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout ?? ""),
          stderr: stderrText,
          code: io.code,
        });
        return;
      }
      if (io !== null) {
        if (io.killed === true) { reject(new AuthError(504, "Git command timed out.")); return; }
        if (String(io.code).includes("MAXBUFFER") || /maxBuffer/i.test(io.message)) {
          reject(new AuthError(413, "Repository output is too large to display. Narrow the path or query."));
          return;
        }
        reject(new AuthError(502, clipError(stderrText || io.message)));
        return;
      }
      resolve({
        stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout ?? ""),
        stderr: stderrText,
        code: 0,
      });
    });
  });
}

async function gitText(mirror: string, args: string[], maxBuffer = 16 * 1024 * 1024): Promise<string> {
  const result = await runGit(mirror, args, maxBuffer);
  if (result.code !== 0) throw new CodeGitError(clipError(result.stderr), result.code);
  return result.stdout.toString("utf8");
}

function safePath(raw: string | undefined, allowEmpty: boolean): string | undefined {
  if (raw === undefined) {
    if (allowEmpty) return undefined;
    throw new AuthError(400, "A file path is required.");
  }
  const path = raw.trim().replace(/^\.\//, "").replace(/\/+$/, "");
  if (path === "") {
    if (allowEmpty) return undefined;
    throw new AuthError(400, "A file path is required.");
  }
  if (path.length > 2000 || path.includes("\0") || path.includes("\\") || path.startsWith("/")) {
    throw new AuthError(400, "Path must be repository-relative.");
  }
  const segments = path.split("/");
  if (segments.some(segment => segment === "" || segment === "." || segment === ".." || segment.toLowerCase() === ".git")) {
    throw new AuthError(400, "Path contains an invalid segment.");
  }
  return path;
}

async function resolveBranchContext(
  db: Db,
  cacheDir: string,
  owner: RepositoryOwner,
  repositoryId: string,
  branchName: string | undefined,
): Promise<CachedBranchContext> {
  const [repo] = await db.select().from(repositories).where(and(
    eq(repositories.id, repositoryId),
    eq(repositories.orgId, owner.orgId),
    eq(repositories.projectId, owner.projectId),
  ));
  if (repo === undefined) throw new AuthError(404, "Repository not found.");
  const wanted = branchName?.trim() || repo.defaultBranch;
  const [branch] = await db.select().from(repositoryBranches).where(and(
    eq(repositoryBranches.repositoryId, repo.id),
    eq(repositoryBranches.name, wanted),
  ));
  const runPrefix = `${RUNNER_RUN_BRANCH_NAMESPACE}/`;
  const isRunBranch = branch === undefined && wanted.startsWith(runPrefix);
  if (branch === undefined && !isRunBranch) {
    throw new AuthError(400, `Branch “${wanted}” is not tracked for repository “${repo.name}”.`);
  }
  if (branch !== undefined && (branch.syncStatus !== "synced" || branch.lastCommitSha === null)) {
    const detail = branch.syncError ?? (branch.syncStatus === "pending" ? "Wait for the first sync." : "Sync it in Project → Repos.");
    throw new AuthError(409, `Branch “${branch.name}” is not up to date: ${detail}`);
  }
  let mirror: string;
  try {
    mirror = repositoryMirrorPath(cacheDir, repo.id);
    await access(mirror);
  } catch {
    throw new AuthError(409, `The local cache for repository “${repo.name}” is missing. Run Sync now in Project → Repos.`);
  }
  if (branch !== undefined) {
    return { repository: repo.name, branch: branch.name, commitSha: branch.lastCommitSha!, mirror };
  }
  if (!isValidBranchName(wanted)) {
    throw new AuthError(400, `Branch “${wanted}” is not a valid run branch.`);
  }
  const result = await runGit(mirror, ["rev-parse", "--verify", `refs/heads/${wanted}^{commit}`]);
  const commitSha = result.stdout.toString("utf8").trim();
  if (result.code !== 0 || commitSha === "") {
    throw new AuthError(404, `Run branch “${wanted}” was not found in repository “${repo.name}”.`);
  }
  return { repository: repo.name, branch: wanted, commitSha, mirror };
}

function parseTreeEntry(raw: string): TreeEntry | undefined {
  const match = /^(\d+) (\w+) ([0-9a-f]+)\s+([\d-]+)\t([\s\S]+)$/.exec(raw);
  if (match === null) return undefined;
  const path = match[5]!;
  const name = path.split("/").pop() ?? path;
  return {
    mode: match[1]!,
    type: match[2]!,
    objectId: match[3]!,
    size: match[4] === "-" ? null : Number(match[4]),
    path,
    name,
  };
}

function entryType(entry: TreeEntry, isDirectory: boolean): RepositoryTreeEntry["type"] {
  if (isDirectory || entry.type === "tree") return "directory";
  if (entry.type === "commit") return "submodule";
  if (entry.mode === "120000") return "symlink";
  return "file";
}

export async function readRepositoryTree(
  db: Db,
  cacheDir: string,
  owner: RepositoryOwner,
  repositoryId: string,
  input: { branch?: string | undefined; path?: string | undefined; offset?: number | undefined },
): Promise<RepositoryTreeResponse> {
  const ctx = await resolveBranchContext(db, cacheDir, owner, repositoryId, input.branch);
  const path = safePath(input.path, true);
  const offset = input.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > 100_000) {
    throw new AuthError(400, "offset must be a non-negative integer.");
  }
  const treeish = path === undefined ? ctx.commitSha : `${ctx.commitSha}:${path}`;
  let raw: string;
  try {
    raw = await gitText(ctx.mirror, ["ls-tree", "-l", "-z", treeish]);
  } catch (err) {
    if (err instanceof CodeGitError) throw new AuthError(404, `Directory “${path ?? ""}” was not found in branch “${ctx.branch}”.`);
    throw err;
  }
  const entries: RepositoryTreeEntry[] = [];
  for (const token of raw.split("\0")) {
    if (token === "") continue;
    const entry = parseTreeEntry(token);
    if (entry === undefined) continue;
    const name = entry.name;
    const fullPath = path === undefined ? name : `${path}/${name}`;
    entries.push({
      name,
      path: fullPath,
      type: entryType(entry, false),
      size: entry.type === "blob" && entry.size !== null ? entry.size : null,
    });
  }
  entries.sort((a, b) =>
    Number(b.type === "directory") - Number(a.type === "directory") || a.name.localeCompare(b.name));
  return {
    repository: ctx.repository,
    branch: ctx.branch,
    commitSha: ctx.commitSha,
    path: path ?? "",
    entries: entries.slice(offset, offset + TREE_PAGE_SIZE),
    total: entries.length,
    more: entries.length > offset + TREE_PAGE_SIZE,
  };
}

export async function readRepositoryFile(
  db: Db,
  cacheDir: string,
  owner: RepositoryOwner,
  repositoryId: string,
  input: { branch?: string | undefined; path: string },
): Promise<RepositoryFileResponse> {
  const ctx = await resolveBranchContext(db, cacheDir, owner, repositoryId, input.branch);
  const path = safePath(input.path, false)!;
  // Look up the exact tree entry first to know type, mode and size without fetching a large blob.
  let metaRaw: string;
  try {
    metaRaw = await gitText(ctx.mirror, ["ls-tree", "-l", "-z", ctx.commitSha, "--", `:(literal)${path}`]);
  } catch (err) {
    if (err instanceof CodeGitError) throw new AuthError(502, err.message);
    throw err;
  }
  const meta = metaRaw.split("\0").filter(Boolean).map(parseTreeEntry).find(entry => entry?.path === path);
  if (meta === undefined) throw new AuthError(404, `File “${path}” was not found in branch “${ctx.branch}”.`);
  if (meta.type === "tree") throw new AuthError(400, `“${path}” is a directory, not a file.`);
  if (meta.type !== "blob") {
    throw new AuthError(400, `“${path}” is a submodule and its contents are not loaded into the cache.`);
  }
  const size = meta.size ?? 0;
  if (size > FILE_LIMIT_BYTES) {
    throw new AuthError(413, `File “${path}” is too large to preview (${size} bytes; limit ${FILE_LIMIT_BYTES}).`);
  }
  const result = await runGit(ctx.mirror, ["cat-file", "blob", meta.objectId], FILE_LIMIT_BYTES + 1024 * 1024);
  if (result.code !== 0) throw new AuthError(502, clipError(result.stderr));
  const bytes = result.stdout;
  if (bytes.includes(0)) {
    throw new AuthError(415, `“${path}” looks like a binary file and cannot be shown as text.`);
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new AuthError(415, `“${path}” is not valid UTF-8 text and cannot be shown.`);
  }
  return {
    repository: ctx.repository,
    branch: ctx.branch,
    commitSha: ctx.commitSha,
    path,
    size,
    text,
    unavailable: null,
    symlink: meta.mode === "120000",
    lfs: text.startsWith("version https://git-lfs.github.com/spec/v1"),
  };
}

export async function searchRepositoryCode(
  db: Db,
  cacheDir: string,
  owner: RepositoryOwner,
  repositoryId: string,
  input: { branch?: string | undefined; query: string; mode: "name" | "content" },
): Promise<RepositorySearchResponse> {
  const ctx = await resolveBranchContext(db, cacheDir, owner, repositoryId, input.branch);
  const query = input.query.trim();
  if (query === "" || query.length > 200 || query.includes("\0")) {
    throw new AuthError(400, "Search query must be 1–200 characters.");
  }
  if (input.mode === "name") {
    let raw: string;
    try {
      raw = await gitText(ctx.mirror, ["ls-tree", "-r", "-z", "--name-only", ctx.commitSha]);
    } catch (err) {
      if (err instanceof CodeGitError) throw new AuthError(502, err.message);
      throw err;
    }
    const needle = query.toLowerCase();
    const matches = raw.split("\0").filter(path => path !== "" && path.toLowerCase().includes(needle));
    return {
      repository: ctx.repository,
      branch: ctx.branch,
      commitSha: ctx.commitSha,
      query,
      mode: "name",
      results: matches.slice(0, SEARCH_RESULT_LIMIT).map(path => ({ path, line: null, text: null })),
      total: matches.length,
      more: matches.length > SEARCH_RESULT_LIMIT,
    };
  }
  const args = ["grep", "-n", "-I", "-F", "-i", "--no-color", "-e", query, ctx.commitSha];
  const result = await runGit(ctx.mirror, args, 16 * 1024 * 1024);
  if (result.code === 1) {
    return {
      repository: ctx.repository, branch: ctx.branch, commitSha: ctx.commitSha,
      query, mode: "content", results: [], total: 0, more: false,
    };
  }
  if (result.code !== 0) throw new AuthError(502, clipError(result.stderr));
  const out = result.stdout.toString("utf8");
  const prefix = `${ctx.commitSha}:`;
  const maps = new Map<string, { path: string; line: number; text: string }>();
  for (const rawLine of out.split(/\r?\n/)) {
    if (rawLine === "") continue;
    const stripped = rawLine.startsWith(prefix) ? rawLine.slice(prefix.length) : rawLine;
    const match = /^(.+?):(\d+):([\s\S]*)$/.exec(stripped);
    if (match === null) continue;
    const path = match[1]!;
    const line = Number(match[2]);
    const text = match[3]!.slice(0, SEARCH_TEXT_LIMIT);
    const key = `${path}:${line}`;
    if (!maps.has(key)) maps.set(key, { path, line, text });
  }
  const all = [...maps.values()];
  return {
    repository: ctx.repository,
    branch: ctx.branch,
    commitSha: ctx.commitSha,
    query,
    mode: "content",
    results: all.slice(0, SEARCH_RESULT_LIMIT),
    total: all.length,
    more: all.length > SEARCH_RESULT_LIMIT,
  };
}
