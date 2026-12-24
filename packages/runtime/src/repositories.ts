import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Pool } from "pg";
import type { RepositoryListInput, RepositoryReadInput, RepositoryReader, RepositorySearchInput } from "./nodes/types.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIST_LIMIT = 400;
const SEARCH_LIMIT = 80;
const SEARCH_LINE_LIMIT = 300;
const MAX_FILE_BYTES = 512 * 1024;

/** Same default as the server so host-dev workers find a cache the server populated. */
export function repositoryCacheDir(): string {
  const configured = process.env.REPOSITORY_CACHE_DIR?.trim();
  if (configured !== undefined && configured !== "") return resolve(configured);
  const dataHome = process.env.XDG_DATA_HOME?.trim() || join(homedir(), ".local", "share");
  return join(dataHome, "flowistry", "repositories");
}

interface RepoRow {
  id: string;
  name: string;
  default_branch: string;
}

interface BranchRow {
  name: string;
  last_commit_sha: string | null;
  sync_status: string;
  sync_error: string | null;
}

function clip(text: string, max = 600): string {
  return text.replace(/\s+/g, " ").trim().slice(0, max);
}

async function execCacheGit(mirror: string, args: string[], maxBuffer = 8 * 1024 * 1024): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolvePromise, reject) => {
    execFile("git", [`--git-dir=${mirror}`, ...args], {
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
      timeout: 15_000,
      maxBuffer,
      encoding: "utf8",
      windowsHide: true,
    }, (err, stdout, stderr) => {
      const io = err as (NodeJS.ErrnoException & { killed?: boolean; signal?: string }) | null;
      if (io !== null && typeof io.code === "number") {
        resolvePromise({ stdout: String(stdout), stderr: String(stderr), code: io.code });
        return;
      }
      if (io !== null) {
        if (io.killed === true) { reject(new Error("Git command timed out.")); return; }
        if (String(io.code).includes("MAXBUFFER") || /maxBuffer/i.test(io.message)) {
          reject(new Error("Repository output is too large; narrow the path or query."));
          return;
        }
        reject(new Error(clip(String(stderr) || io.message)));
        return;
      }
      resolvePromise({ stdout: String(stdout), stderr: String(stderr), code: 0 });
    });
  });
}

function gitError(stderr: string): Error {
  const message = clip(stderr.replace(/^fatal:\s*/i, "")) || "Git command failed.";
  return new Error(message);
}

function safeRepoPath(path: string, allowEmpty: boolean): string | undefined {
  const cleaned = path.trim().replace(/^\.\//, "");
  if (cleaned === "") {
    if (allowEmpty) return undefined;
    throw new Error("Path must be a non-empty repository-relative file path.");
  }
  if (cleaned.includes("\0") || cleaned.length > 500 || cleaned.startsWith("/") || cleaned.startsWith("\\")) {
    throw new Error("Path must be repository-relative, without leading slash or control characters.");
  }
  if (cleaned.split(/[\\/]/).some(segment => segment === "..")) {
    throw new Error("Path must stay inside the repository (no “..” segments).");
  }
  return cleaned;
}

async function resolveRepository(pool: Pool, projectId: string, ref: string | undefined): Promise<RepoRow> {
  const { rows } = await pool.query<RepoRow>(
    "SELECT id, name, default_branch FROM repositories WHERE project_id = $1 ORDER BY name, id", [projectId]);
  if (ref !== undefined && ref.trim() !== "") {
    const needle = ref.trim();
    const found = (UUID.test(needle) ? rows.find(row => row.id === needle) : undefined)
      ?? rows.find(row => row.name.toLowerCase() === needle.toLowerCase());
    if (found === undefined) throw new Error(`No repository named “${needle}” is connected to this project.`);
    return found;
  }
  if (rows.length === 0) throw new Error("No repositories are connected to this project. Connect one in Project → Repos first.");
  if (rows.length > 1) throw new Error(`This project has several repositories (${rows.map(row => row.name).join(", ")}). Pass “repository” to choose one.`);
  return rows[0]!;
}

async function resolveBranch(pool: Pool, repo: RepoRow, requested: string | undefined): Promise<BranchRow> {
  const table = "repository_branches";
  const { rows } = await pool.query<BranchRow>(
    `SELECT name, last_commit_sha, sync_status, sync_error FROM ${table} WHERE repository_id = $1 ORDER BY is_default DESC, name`,
    [repo.id]);
  const wanted = requested !== undefined && requested.trim() !== "" ? requested.trim() : repo.default_branch;
  const branch = rows.find(row => row.name === wanted);
  if (branch === undefined) {
    const tracked = rows.map(row => row.name).join(", ") || "none";
    throw new Error(`Branch “${wanted}” is not tracked for repository “${repo.name}” (tracked: ${tracked}).`);
  }
  if (branch.sync_status !== "synced" || branch.last_commit_sha === null) {
    const detail = branch.sync_error ?? (branch.sync_status === "pending" ? "wait for the first sync." : "sync it in Project → Repos.");
    throw new Error(`Branch “${branch.name}” of “${repo.name}” is not up to date: ${detail}`);
  }
  return branch;
}

async function ensureMirror(cacheDir: string, repo: RepoRow): Promise<string> {
  const mirror = join(cacheDir, `${repo.id}.git`);
  try { await access(mirror); }
  catch { throw new Error(`The local cache for repository “${repo.name}” is missing. Run Sync now in Project → Repos.`); }
  return mirror;
}

export function createRepositoryReader(pool: Pool, projectId: string, cacheDir = repositoryCacheDir()): RepositoryReader {
  async function context(input: { repository?: string | undefined; branch?: string | undefined }) {
    const repo = await resolveRepository(pool, projectId, input.repository);
    const branch = await resolveBranch(pool, repo, input.branch);
    const mirror = await ensureMirror(cacheDir, repo);
    return { repo, branch, mirror };
  }

  return {
    async listFiles(input: RepositoryListInput) {
      const { repo, branch, mirror } = await context(input);
      const path = safeRepoPath(input.path ?? "", true);
      const args = ["ls-tree", "-r", "--name-only", branch.name];
      if (path !== undefined) args.push("--", path);
      const result = await execCacheGit(mirror, args);
      if (result.code !== 0) throw gitError(result.stderr);
      const all = result.stdout.split(/\r?\n/).filter(line => line !== "");
      return {
        repository: repo.name,
        branch: branch.name,
        commitSha: branch.last_commit_sha,
        files: all.slice(0, LIST_LIMIT),
        truncated: all.length > LIST_LIMIT,
      };
    },

    async readFile(input: RepositoryReadInput) {
      const { repo, branch, mirror } = await context(input);
      const path = safeRepoPath(input.path, false)!;
      const refPath = `${branch.name}:${path}`;
      const size = await execCacheGit(mirror, ["cat-file", "-s", refPath], 64 * 1024);
      if (size.code !== 0) throw gitError(size.stderr);
      const bytes = Number(size.stdout.trim());
      if (!Number.isFinite(bytes)) throw new Error(`Could not read “${path}” from branch “${branch.name}”.`);
      if (bytes > MAX_FILE_BYTES) throw new Error(`File “${path}” is too large to read (${bytes} bytes; limit ${MAX_FILE_BYTES}).`);
      const type = await execCacheGit(mirror, ["cat-file", "-t", refPath], 64 * 1024);
      if (type.code !== 0) throw gitError(type.stderr);
      if (type.stdout.trim() !== "blob") throw new Error(`“${path}” is a ${type.stdout.trim()}, not a file.`);
      const content = await execCacheGit(mirror, ["cat-file", "blob", refPath], MAX_FILE_BYTES * 2);
      if (content.code !== 0) throw gitError(content.stderr);
      if (content.stdout.includes("\u0000")) throw new Error(`“${path}” looks like a binary file and cannot be read as text.`);
      return {
        repository: repo.name,
        branch: branch.name,
        commitSha: branch.last_commit_sha,
        path,
        content: content.stdout,
      };
    },

    async search(input: RepositorySearchInput) {
      const { repo, branch, mirror } = await context(input);
      const query = input.query.trim();
      if (query === "" || query.length > 200 || query.includes("\u0000")) {
        throw new Error("Query must be 1–200 characters of literal text.");
      }
      const path = safeRepoPath(input.path ?? "", true);
      const args = ["grep", "-n", "-I", "-F", "-i", "--no-color", "-e", query, branch.name];
      if (path !== undefined) args.push("--", path);
      const result = await execCacheGit(mirror, args);
      if (result.code === 1) {
        return {
          repository: repo.name, branch: branch.name, commitSha: branch.last_commit_sha,
          matches: [], truncated: false,
        };
      }
      if (result.code !== 0) throw gitError(result.stderr);
      const lines = result.stdout.split(/\r?\n/).filter(line => line !== "");
      return {
        repository: repo.name,
        branch: branch.name,
        commitSha: branch.last_commit_sha,
        matches: lines.slice(0, SEARCH_LIMIT).map(line => line.slice(0, SEARCH_LINE_LIMIT)),
        truncated: lines.length > SEARCH_LIMIT,
      };
    },
  };
}
