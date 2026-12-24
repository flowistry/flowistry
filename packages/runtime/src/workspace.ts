import { execFile, spawn } from "node:child_process";
import { lstat, mkdir, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import {
  isValidBranchName, runnerRunRefPrefix,
  type RunSnapshot, type RunnerRepositoryDescriptor, type WorkspaceSummary,
} from "@flowistry/core";
import type {
  FileCreateInput, FileDeleteInput, FileDeleteResult, FileEditInput, FileEditResult, FileListEntry,
  FileListInput, FileListResult, FileMutationResult, FileReadInput, FileReadResult, FileWriteInput,
  GitCloneInput, GitCloneResult, GitCommitResult, GitDiffInput, GitDiffResult, GitMergeInput, GitMergeResult, GitPushResult,
  GrepInput, GrepMatch, GrepResult,
  RepositoryListInput, RepositoryReadInput, RepositoryReader, RepositorySearchInput, WorkspaceFiles,
} from "./nodes/types.js";
import { JobApiError, type JobClient } from "./job-client.js";

const MAX_FILE_BYTES = 512 * 1024;
const LIST_LIMIT = 400;
const SEARCH_LIMIT = 80;
const SEARCH_LINE_LIMIT = 300;
const MAX_PATCH_BYTES = 5 * 1024 * 1024;

interface GitResult { stdout: string; stderr: string; code: number }

type CloneOptions = Pick<GitCloneInput, "directory" | "sourceBranch"> & { implicit?: boolean | undefined };

export interface RepoEntry {
  descriptor: RunnerRepositoryDescriptor;
  dir: string;
  branch: string;
  baseSha: string;
  /** True when cloned lazily for a repository-specific operation rather than by a Clone node. */
  implicit?: boolean;
}

function cleanGitError(stderr: string, fallback: string): string {
  const text = stderr
    .replace(/(https?:\/\/)[^@\s/]+@/g, "$1")
    .replace(/\u001b\[[0-9;]*m/g, "")
    .trim();
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const picked = lines.slice(-3).join(" ") || fallback;
  return picked.slice(0, 600);
}

function safeGitEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    HOME: process.env.HOME ?? "/tmp",
    TMPDIR: process.env.TMPDIR ?? "/tmp",
    LANG: process.env.LANG ?? "C.UTF-8",
    LC_ALL: process.env.LC_ALL ?? "C.UTF-8",
    GIT_TERMINAL_PROMPT: "0",
    GIT_OPTIONAL_LOCKS: "0",
    ...extra,
  };
}

function runGitFile(args: string[], cwd: string, env: NodeJS.ProcessEnv, timeoutMs = 120_000, maxBuffer = 16 * 1024 * 1024): Promise<GitResult> {
  return new Promise((resolvePromise, reject) => {
    execFile("git", args, { cwd, env, timeout: timeoutMs, maxBuffer, encoding: "utf8", windowsHide: true }, (err, stdout, stderr) => {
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
        reject(new Error(cleanGitError(String(stderr), io.message)));
        return;
      }
      resolvePromise({ stdout: String(stdout), stderr: String(stderr), code: 0 });
    });
  });
}

function checkedRelative(path: string, allowEmpty: boolean): string | undefined {
  const cleaned = path.trim().replace(/^\.\//, "");
  if (cleaned === "") {
    if (allowEmpty) return undefined;
    throw new Error("Path must be a non-empty repository-relative path.");
  }
  if (cleaned.includes("\0") || /[\u0000-\u001f\u007f]/.test(cleaned) || cleaned.length > 1000) {
    throw new Error("Path contains invalid or control characters.");
  }
  if (isAbsolute(cleaned) || cleaned.startsWith("\\")) {
    throw new Error("Path must be relative, without a leading slash.");
  }
  if (cleaned.split(/[\\/]/).some(segment => segment === "..")) {
    throw new Error("Path must stay inside the workspace (no “..” segments).");
  }
  return cleaned;
}

function isInside(base: string, candidate: string): boolean {
  const rel = relative(base, candidate);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function clipText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function isMissingPath(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | null)?.code === "ENOENT";
}

function checkedFilePath(path: string): string {
  if (path.includes("\\")) throw new Error("File tool paths must use forward slashes (“/”).");
  const cleaned = checkedRelative(path, false)!;
  const segments = cleaned.split("/");
  if (segments.some(segment => segment === "" || segment === "." || segment === "..")) {
    throw new Error("File tool path contains invalid segments.");
  }
  if (segments.some(segment => segment.toLowerCase() === ".git")) {
    throw new Error("File tools cannot access .git.");
  }
  return segments.join("/");
}

/**
 * Run-scoped workspace. Every run gets an empty home directory `<root>/run-<runId>/`; generic
 * commands and File I/O always start there. A Clone repository node can clone into that home
 * directory or a subfolder inside it, checked out on a deterministic work branch at the server's
 * pinned base commit. Repository-specific operations without an explicit clone use a private
 * `.repos/` area so they never leak repository files into the run home. Every path operation is
 * confined to the workspace root, including symlinks.
 */
export class RunWorkspace {
  private readonly root: string;
  private defaultDescriptor: RunnerRepositoryDescriptor | null | undefined;
  private defaultRepoId: string | null = null;
  private readonly entries = new Map<string, RepoEntry>();
  private readonly pending = new Map<string, Promise<RepoEntry>>();
  private homePromise: Promise<string> | null = null;

  constructor(
    private readonly client: JobClient,
    private readonly snapshot: RunSnapshot,
    options?: { rootDir?: string | undefined },
  ) {
    this.root = resolve(options?.rootDir ?? process.env.FLOWISTRY_WORKSPACE_DIR?.trim() ?? "/workspace");
  }

  get rootDir(): string { return this.root; }

  private async defaultRepoDescriptor(): Promise<RunnerRepositoryDescriptor | null> {
    if (this.defaultDescriptor !== undefined) return this.defaultDescriptor;
    try {
      const descriptor = await this.client.getRepository();
      this.defaultDescriptor = descriptor;
      return descriptor;
    } catch (err) {
      if (err instanceof JobApiError && err.status === 404 && /No repositories are connected/i.test(err.message)) {
        this.defaultDescriptor = null;
        return null;
      }
      throw err;
    }
  }

  /** Empty home directory for this run: `<root>/run-<runId>/`. */
  private async homeDir(): Promise<string> {
    if (this.homePromise === null) {
      const dir = join(this.root, `run-${this.snapshot.runId}`);
      this.homePromise = mkdir(dir, { recursive: true }).then(() => realpath(dir));
    }
    return this.homePromise;
  }

  private async prepareCloneTarget(target: string, label: string): Promise<void> {
    const existing = await this.lstatOrNull(target);
    if (existing !== null) {
      if (existing.isSymbolicLink()) throw new Error(`Clone destination “${label}” is a symbolic link.`);
      if (!existing.isDirectory()) throw new Error(`Clone destination “${label}” exists and is not a directory.`);
      const items = await readdir(target);
      if (items.length > 0) {
        throw new Error(`Clone destination “${label}” is not empty. Use an empty folder or choose a new subfolder inside the run home.`);
      }
      return;
    }
    await mkdir(dirname(target), { recursive: true });
  }

  private async explicitCloneTarget(rawDirectory?: string): Promise<{ target: string; label: string }> {
    const home = await this.homeDir();
    const raw = (rawDirectory ?? "").trim();
    if (raw === "" || raw === "." || raw === "./") return { target: home, label: "." };
    if (raw.includes("\\")) throw new Error("Clone destination must use forward slashes (“/”).");
    const cleaned = checkedRelative(raw, false)!;
    const segments = cleaned.split("/");
    if (segments.some(segment => segment === "" || segment === "." || segment === "..")) {
      throw new Error("Clone destination contains invalid path segments.");
    }
    if (segments.some(segment => segment.toLowerCase() === ".git")) {
      throw new Error("Clone destination cannot target .git.");
    }
    const lexicalTarget = resolve(home, segments.join("/"));
    if (!isInside(home, lexicalTarget)) throw new Error("Clone destination must stay inside the run home directory.");
    await mkdir(dirname(lexicalTarget), { recursive: true });
    const parentReal = await realpath(dirname(lexicalTarget));
    if (!isInside(home, parentReal)) throw new Error("Clone destination escapes the run home through a symbolic link.");
    const finalTarget = join(parentReal, segments[segments.length - 1]!);
    return { target: finalTarget, label: segments.join("/") };
  }

  /** Private location for implicit repository lookups; keeps the run home free of unexpected files. */
  private async implicitCloneTarget(descriptor: RunnerRepositoryDescriptor): Promise<{ target: string; label: string }> {
    const target = join(this.root, ".repos", `run-${this.snapshot.runId}`, descriptor.id);
    await mkdir(dirname(target), { recursive: true });
    return { target, label: `.repos/${descriptor.id}` };
  }

  private async cloneEntry(
    descriptor: RunnerRepositoryDescriptor, target: string, label: string, implicit = false,
  ): Promise<RepoEntry> {
    await mkdir(this.root, { recursive: true });
    await this.prepareCloneTarget(target, label);
    const dir = target;
    const cloneUrl = this.client.gitRepositoryUrl(descriptor.id);
    const clone = await runGitFile([
      "clone", "--no-tags", "--branch", descriptor.branch, "--single-branch", cloneUrl, dir,
    ], this.root, safeGitEnv(this.client.gitAuthEnv()), 180_000, 32 * 1024 * 1024);
    if (clone.code !== 0) {
      throw new Error(`Could not clone repository “${descriptor.name}” from the local cache: ${cleanGitError(clone.stderr, "git clone failed")}`);
    }
    const baseEnv = safeGitEnv();
    const git = async (args: string[], timeoutMs = 60_000): Promise<GitResult> => {
      const result = await runGitFile(args, dir, baseEnv, timeoutMs, 16 * 1024 * 1024);
      return result;
    };
    const configName = await runGitFile(["config", "user.name", "Flowistry Runner"], dir, baseEnv, 10_000);
    if (configName.code !== 0) throw new Error("Could not configure git identity in the workspace.");
    await runGitFile(["config", "user.email", "flowistry-runner@local"], dir, baseEnv, 10_000);
    const workBranch = `flowistry/run-${this.snapshot.runNumber}`;
    if (descriptor.baseSha !== null && descriptor.baseSha !== "") {
      const hasBase = await git(["rev-parse", "--verify", `${descriptor.baseSha}^{commit}`], 15_000);
      if (hasBase.code !== 0) {
        throw new Error(
          `Base commit ${descriptor.baseSha.slice(0, 12)} is not available in the local cache for repository `
          + `“${descriptor.name}”. Run Sync and start the run again.`,
        );
      }
      const checkout = await git(["checkout", "-B", workBranch, descriptor.baseSha], 60_000);
      if (checkout.code !== 0) {
        throw new Error(`Could not check out work branch: ${cleanGitError(checkout.stderr, "git checkout failed")}`);
      }
    } else {
      const checkout = await git(["checkout", "-B", workBranch], 60_000);
      if (checkout.code !== 0) throw new Error(`Could not check out work branch: ${cleanGitError(checkout.stderr, "git checkout failed")}`);
    }
    const head = await git(["rev-parse", "HEAD"], 15_000);
    if (head.code !== 0) throw new Error("Could not resolve workspace HEAD.");
    return { descriptor, dir, branch: workBranch, baseSha: head.stdout.trim(), ...(implicit ? { implicit: true } : {}) };
  }

  /**
   * Resolves and clones one repository, or null when the project has no connectors.
   * `directory` is relative to the run home (`"."`/blank = the run home itself). Repository
   * operations that did not come from a Clone node clone privately so they never touch the home.
   */
  async ensureRepository(
    ref?: string,
    options?: CloneOptions,
  ): Promise<RepoEntry | null> {
    const source = options?.sourceBranch?.trim();
    let descriptor: RunnerRepositoryDescriptor | null;
    if (!source && !ref?.trim()) {
      descriptor = await this.defaultRepoDescriptor();
      if (descriptor === null) return null;
      if (!options?.implicit && descriptor.branch !== descriptor.defaultBranch) {
        descriptor = await this.client.getRepository(descriptor.id);
      }
      this.defaultRepoId = descriptor.id;
    } else {
      descriptor = await this.client.getRepository(ref?.trim() || this.defaultRepoId || undefined, source);
      if (source && descriptor.branch !== source) {
        throw new Error(`Expected source branch “${source}” but the server returned “${descriptor.branch}”.`);
      }
      if (this.defaultRepoId === null) {
        // An explicit repository used first is the natural default for commands and summary.
        this.defaultRepoId = descriptor.id;
        this.defaultDescriptor = descriptor;
      }
    }
    const pending = this.pending.get(descriptor.id);
    const existing = pending ? await pending : this.entries.get(descriptor.id);
    if (existing !== undefined) {
      // A repository looked up implicitly earlier can still be explicitly cloned by a Clone node.
      if (existing.implicit === true && options?.implicit !== true) {
        const target = await this.explicitCloneTarget(options?.directory);
        const entry = await this.cloneEntry(descriptor, target.target, target.label, false);
        this.entries.set(descriptor.id, entry);
        await rm(existing.dir, { recursive: true, force: true }).catch(() => undefined);
        return entry;
      }
      if (options?.implicit !== true) {
        const branch = source || descriptor.defaultBranch;
        if (existing.descriptor.branch !== branch) {
          throw new Error(`Repository “${descriptor.name}” is already cloned from “${existing.descriptor.branch}”. Cannot reuse it for “${branch}”.`);
        }
        const requested = (options?.directory ?? "").trim();
        if (requested !== "" && requested !== "." && requested !== "./") {
          const home = await this.homeDir();
          const expected = resolve(home, checkedRelative(requested, false)!);
          if (resolve(existing.dir) !== expected) {
            throw new Error(
              `Repository “${descriptor.name}” is already cloned in this run. Use the same folder or remove the earlier clone.`,
            );
          }
        }
      }
      return existing;
    }
    const location = options?.implicit === true
      ? this.implicitCloneTarget(descriptor)
      : this.explicitCloneTarget(options?.directory);
    const promise = location.then(async ({ target, label }) => {
      const entry = await this.cloneEntry(descriptor, target, label, options?.implicit === true);
      this.entries.set(descriptor.id, entry);
      return entry;
    }).finally(() => { this.pending.delete(descriptor.id); });
    this.pending.set(descriptor.id, promise);
    return promise;
  }

  private async activeEntry(ref?: string, options?: CloneOptions): Promise<RepoEntry> {
    const entry = await this.ensureRepository(ref, options);
    if (entry === null) throw new Error("No repositories are connected to this project. Connect one in Project → Repos first.");
    return entry;
  }

  private async confine(baseDir: string, relativePath: string, mustExist: boolean): Promise<string> {
    const base = await realpath(baseDir);
    const candidate = resolve(baseDir, relativePath);
    if (!isInside(baseDir, candidate)) throw new Error("Path must stay inside the workspace.");
    if (!mustExist) return candidate;
    let real: string;
    try { real = await realpath(candidate); }
    catch { throw new Error(`Path “${relativePath}” does not exist in the workspace.`); }
    if (!isInside(base, real)) throw new Error("Path escapes the workspace through a symbolic link.");
    return real;
  }

  /** Working directory for generic commands and file tools: always the run home directory. */
  private async workspaceDir(): Promise<string> {
    return this.homeDir();
  }

  /**
   * Resolves a command's working directory relative to the run home directory, or relative to an
   * optional workspace-relative root directory. Both the root and the final cwd stay confined to
   * the workspace, including through symlinks.
   */
  async resolveCommandDir(cwd?: string, root?: string | undefined): Promise<string> {
    const base = await this.fileBase(await this.workspaceDir(), root, "Agent root directory");
    const value = (cwd ?? "").trim();
    if (value === "") {
      await mkdir(base, { recursive: true });
      return await realpath(base);
    }
    const cleaned = checkedRelative(value, false)!;
    const dir = await this.confine(base, cleaned, false);
    let info;
    try { info = await stat(dir); }
    catch { throw new Error(`Working directory “${value}” does not exist in the workspace.`); }
    if (!info.isDirectory()) throw new Error(`Working directory “${value}” is not a directory.`);
    const real = await realpath(dir);
    const realBase = await realpath(base);
    if (!isInside(realBase, real)) throw new Error("Working directory escapes the workspace through a symbolic link.");
    return real;
  }

  private async git(entry: RepoEntry, args: string[], timeoutMs = 30_000): Promise<GitResult> {
    return runGitFile(args, entry.dir, safeGitEnv(), timeoutMs, 16 * 1024 * 1024);
  }

  private async headSha(entry: RepoEntry): Promise<string> {
    const result = await this.git(entry, ["rev-parse", "HEAD"], 15_000);
    return result.code === 0 ? result.stdout.trim() : entry.baseSha;
  }

  private async gitWithAuth(entry: RepoEntry, args: string[], timeoutMs = 120_000): Promise<GitResult> {
    return runGitFile(args, entry.dir, safeGitEnv(this.client.gitAuthEnv()), timeoutMs, 16 * 1024 * 1024);
  }

  private async currentBranch(entry: RepoEntry): Promise<string> {
    const result = await this.git(entry, ["rev-parse", "--abbrev-ref", "HEAD"], 15_000);
    if (result.code !== 0) throw new Error(cleanGitError(result.stderr, "Could not read the current branch."));
    const branch = result.stdout.trim();
    if (branch === "" || branch === "HEAD") throw new Error("The workspace is in detached HEAD state; check out a branch first.");
    return branch;
  }

  private checkedBranch(raw: string, what: string): string {
    const branch = raw.trim();
    if (!isValidBranchName(branch)) throw new Error(`${what} “${branch}” is not a valid branch name.`);
    return branch;
  }

  /** Clones (or returns the already cloned) repository into a run-home folder (default: run home). */
  async cloneRepository(input: GitCloneInput | string = {}): Promise<GitCloneResult> {
    const normalized = typeof input === "string" ? { repository: input } : input;
    const sourceBranch = normalized.sourceBranch?.trim();
    if (sourceBranch) this.checkedBranch(sourceBranch, "Source branch");
    const entry = await this.activeEntry(normalized.repository, { directory: normalized.directory, sourceBranch });
    return {
      repositoryId: entry.descriptor.id,
      repository: entry.descriptor.name,
      directory: entry.dir,
      branch: entry.branch,
      commit: await this.headSha(entry),
    };
  }

  /** Stages all changes, switches/creates a branch when asked, and commits the staged tree. */
  async commitChanges(input: {
    repository?: string | undefined;
    message: string;
    branch?: string | undefined;
  }): Promise<GitCommitResult> {
    const message = input.message.trim();
    if (message === "") throw new Error("Commit changes needs a commit message.");
    const entry = await this.activeEntry(input.repository, { implicit: true });
    let branch = await this.currentBranch(entry);
    const requested = input.branch?.trim() ?? "";
    if (requested !== "") {
      const wanted = this.checkedBranch(requested, "Branch");
      if (wanted !== branch) {
        const exists = await this.git(entry, ["show-ref", "--verify", "--quiet", `refs/heads/${wanted}`], 15_000);
        const checkout = exists.code === 0
          ? await this.git(entry, ["checkout", wanted], 60_000)
          : await this.git(entry, ["checkout", "-b", wanted], 60_000);
        if (checkout.code !== 0) {
          throw new Error(`Could not switch to branch “${wanted}”: ${cleanGitError(checkout.stderr, "git checkout failed")}`);
        }
        branch = wanted;
      }
    }
    const added = await this.git(entry, ["add", "-A"], 60_000);
    if (added.code !== 0) throw new Error(`Could not stage changes: ${cleanGitError(added.stderr, "git add failed")}`);
    const staged = await this.git(entry, ["diff", "--cached", "--quiet"], 60_000);
    if (staged.code !== 0 && staged.code !== 1) {
      throw new Error(`Could not inspect staged changes: ${cleanGitError(staged.stderr, "git diff failed")}`);
    }
    // Resolving every conflict in favor of the target still needs a two-parent merge commit.
    if (staged.code === 0 && !await this.mergeInProgress(entry)) {
      const head = await this.git(entry, ["rev-parse", "HEAD"], 15_000);
      if (head.code !== 0) throw new Error("Could not resolve workspace HEAD.");
      entry.branch = branch;
      return { commit: head.stdout.trim(), branch, changed: false };
    }
    const committed = await this.git(entry, ["commit", "-m", message], 120_000);
    if (committed.code !== 0) {
      throw new Error(`Could not commit changes: ${cleanGitError(committed.stderr || committed.stdout, "git commit failed")}`);
    }
    const head = await this.git(entry, ["rev-parse", "HEAD"], 15_000);
    if (head.code !== 0) throw new Error("Could not resolve workspace HEAD.");
    entry.branch = branch;
    return { commit: head.stdout.trim(), branch, changed: true };
  }

  private async mergeInProgress(entry: RepoEntry): Promise<boolean> {
    return (await this.git(entry, ["rev-parse", "--verify", "--quiet", "MERGE_HEAD"])).code === 0;
  }

  async mergeBranches(input: GitMergeInput): Promise<GitMergeResult> {
    const entry = await this.activeEntry(input.repository, { implicit: true });
    const current = await this.currentBranch(entry);
    const sourceBranch = this.checkedBranch(input.sourceBranch || current, "Source branch");
    const targetBranch = this.checkedBranch(input.targetBranch || entry.descriptor.defaultBranch, "Target branch");
    if (sourceBranch === targetBranch) throw new Error("Choose different source and target branches for Git Merge.");
    const status = await this.git(entry, ["status", "--porcelain", "--untracked-files=normal"]);
    if (status.code !== 0) throw new Error(cleanGitError(status.stderr, "Could not inspect the workspace."));
    if (status.stdout !== "" || await this.mergeInProgress(entry))
      throw new Error("Git Merge needs a clean workspace. Commit changes or finish the previous merge first.");

    // Clones are single-branch. Resolve local work first, fetching any other source and the
    // refreshed target explicitly from the lease-scoped mirror, never the upstream remote.
    const tracked = await this.client.refreshMergeBranches(entry.descriptor.id);
    const local = async (name: string) => {
      const ref = `refs/heads/${name}`;
      const exists = await this.git(entry, ["show-ref", "--verify", "--quiet", ref]);
      if (exists.code !== 0 && exists.code !== 1) throw new Error(cleanGitError(exists.stderr, `Could not inspect “${name}”.`));
      return exists.code === 0 ? ref : undefined;
    };
    const fetchTip = async (name: string): Promise<string> => {
      const branch = tracked.find(row => row.name === name);
      if (branch?.error) throw new Error(`Could not refresh branch “${name}”: ${branch.error}`);
      const fetched = await this.gitWithAuth(entry, [
        "fetch", "--no-tags", "--no-recurse-submodules", this.client.gitRepositoryUrl(entry.descriptor.id), `refs/heads/${name}`,
      ]);
      if (fetched.code !== 0)
        throw new Error(`Could not fetch “${name}” from the repository cache: ${cleanGitError(fetched.stderr, "git fetch failed")}`);
      const tip = await this.git(entry, ["rev-parse", "--verify", "FETCH_HEAD^{commit}"]);
      if (tip.code !== 0) throw new Error(`Could not resolve branch “${name}”.`);
      return tip.stdout.trim();
    };
    const source = await local(sourceBranch) ?? await fetchTip(sourceBranch);
    const target = await local(targetBranch);
    const freshTarget = target === undefined || tracked.some(row => row.name === targetBranch)
      ? await fetchTip(targetBranch) : undefined;
    if (targetBranch !== current) {
      const switched = await this.git(entry, target === undefined
        ? ["switch", "--no-track", "-c", targetBranch, freshTarget!]
        : ["switch", "--no-guess", targetBranch], 60_000);
      if (switched.code !== 0)
        throw new Error(`Could not switch to “${targetBranch}”: ${cleanGitError(switched.stderr, "git switch failed")}`);
    }
    entry.branch = targetBranch;
    if (target !== undefined && freshTarget !== undefined) {
      // Advance a stale checkout without ever resetting locally committed work.
      const advance = await this.git(entry, ["merge", "--ff-only", "--no-edit", freshTarget], 120_000);
      if (advance.code !== 0)
        throw new Error(`Could not fast-forward “${targetBranch}”: ${cleanGitError(advance.stderr, "local and upstream histories diverged")}`);
    }
    const merged = await this.git(entry, [
      "merge", "--ff", "--no-edit", "-m", `Merge ${sourceBranch} into ${targetBranch}`, source,
    ], 120_000);
    const result = { repository: entry.descriptor.name, sourceBranch, targetBranch };
    if (merged.code === 0) {
      const head = await this.git(entry, ["rev-parse", "--verify", "HEAD"]);
      if (head.code !== 0) throw new Error("Could not resolve the merged commit.");
      return { ...result, commit: head.stdout.trim(), conflictedFiles: [] };
    }
    // An exit code alone cannot distinguish a conflict from a failed Git operation.
    if (merged.code === 1 && await this.mergeInProgress(entry)) {
      const files = await this.git(entry, ["diff", "--name-only", "--diff-filter=U", "-z"]);
      if (files.code !== 0) throw new Error(cleanGitError(files.stderr, "Could not list merge conflicts."));
      const conflictedFiles = files.stdout.split("\0").filter(Boolean);
      if (conflictedFiles.length > 0) return { ...result, commit: "", conflictedFiles };
    }
    throw new Error(`Could not merge “${sourceBranch}” into “${targetBranch}”: ${cleanGitError(merged.stderr || merged.stdout, "git merge failed")}`);
  }

  /** Pushes a local branch to the run-scoped branch namespace in the server's mirror cache. */
  private async pushEntryBranch(entry: RepoEntry, localBranch: string, cacheBranch: string): Promise<{ ref: string; commit: string }> {
    const branch = this.checkedBranch(localBranch, "Local branch");
    const target = this.checkedBranch(cacheBranch, "Cache branch");
    const exists = await this.git(entry, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], 15_000);
    if (exists.code !== 0) throw new Error(`Local branch “${branch}” does not exist in the workspace.`);
    const head = await this.git(entry, ["rev-parse", `refs/heads/${branch}`], 15_000);
    if (head.code !== 0) throw new Error(`Could not resolve local branch “${branch}”.`);
    const remoteRef = `${runnerRunRefPrefix(this.snapshot.runId)}${target}`;
    const url = this.client.gitRepositoryUrl(entry.descriptor.id);
    const pushed = await this.gitWithAuth(entry, [
      "push", "--porcelain", url, `refs/heads/${branch}:${remoteRef}`,
    ], 120_000);
    if (pushed.code !== 0) {
      throw new Error(`Could not push branch “${branch}” to the local repository cache: ${cleanGitError(pushed.stderr || pushed.stdout, "git push failed")}`);
    }
    return { ref: remoteRef, commit: head.stdout.trim() };
  }

  async pushBranch(input: {
    repository?: string | undefined;
    branch?: string | undefined;
  }): Promise<GitPushResult> {
    const entry = await this.activeEntry(input.repository, { implicit: true });
    const branch = input.branch?.trim() || await this.currentBranch(entry);
    const pushed = await this.pushEntryBranch(entry, branch, branch);
    return {
      repositoryId: entry.descriptor.id,
      repository: entry.descriptor.name,
      branch,
      ref: pushed.ref,
      commit: pushed.commit,
    };
  }

  async pushUpstream(input: {
    repository?: string | undefined;
    branch?: string | undefined;
  }): Promise<GitPushResult> {
    const entry = await this.activeEntry(input.repository, { implicit: true });
    const localBranch = await this.currentBranch(entry);
    const target = this.checkedBranch(input.branch?.trim() || localBranch, "Upstream branch");
    const pushed = await this.pushEntryBranch(entry, localBranch, target);
    const response = await this.client.pushUpstream(entry.descriptor.id, { ref: pushed.ref, branch: target });
    return {
      repositoryId: entry.descriptor.id,
      repository: entry.descriptor.name,
      branch: response.branch,
      ref: pushed.ref,
      commit: response.commitSha,
    };
  }

  /**
   * Builds unified diffs and a `--stat`-style summary for untracked files, which plain
   * `git diff` omits. Returns empty strings when there is nothing to show.
   */
  private async untrackedPatch(entry: RepoEntry, files: string[]): Promise<{ diff: string; stat: string }> {
    const diffParts: string[] = [];
    const statRows: string[] = [];
    let insertions = 0;
    let deletions = 0;
    let counted = 0;
    for (const file of files) {
      const patch = await this.git(
        entry,
        ["diff", "--no-index", "--no-color", "--", "/dev/null", file],
        120_000,
      );
      // `git diff --no-index` exits with 1 when the files differ, which is the normal case.
      if ((patch.code === 0 || patch.code === 1) && patch.stdout.trim() !== "") {
        diffParts.push(patch.stdout.endsWith("\n") ? patch.stdout : `${patch.stdout}\n`);
      }
      const numstat = await this.git(
        entry,
        ["diff", "--no-index", "--numstat", "--", "/dev/null", file],
        60_000,
      );
      const line = (numstat.code === 0 || numstat.code === 1)
        ? numstat.stdout.split(/\r?\n/).find(part => part.trim() !== "")
        : undefined;
      if (line === undefined) continue;
      const [addedRaw, deletedRaw] = line.split("\t");
      counted += 1;
      if (addedRaw === "-" || deletedRaw === "-") {
        statRows.push(` ${file} | Bin`);
        continue;
      }
      const added = Number(addedRaw);
      const deleted = Number(deletedRaw);
      if (!Number.isFinite(added) || !Number.isFinite(deleted)) continue;
      insertions += added;
      deletions += deleted;
      const total = added + deleted;
      const bars = `${"+".repeat(Math.min(added, 40))}${"-".repeat(Math.min(deleted, 40))}`;
      statRows.push(` ${file} | ${total}${bars === "" ? "" : ` ${bars}`}`);
    }
    if (counted === 0) return { diff: diffParts.join(""), stat: "" };
    const summary = ` ${counted} file${counted === 1 ? "" : "s"} changed`
      + (insertions > 0 ? `, ${insertions} insertion${insertions === 1 ? "" : "s"}(+)` : "")
      + (deletions > 0 ? `, ${deletions} deletion${deletions === 1 ? "" : "s"}(-)` : "");
    return {
      diff: diffParts.join(""),
      stat: `${statRows.join("\n")}\n${summary}\n`,
    };
  }

  /** Reads the working tree, staged, unstaged or run-base diff for a repository. */
  async diffRepository(input: GitDiffInput): Promise<GitDiffResult> {
    const entry = await this.activeEntry(input.repository, { implicit: true });
    const mode = input.mode ?? "working";
    const path = checkedRelative(input.path ?? "", true);
    const pathArgs = path === undefined ? [] : ["--", path];
    const modeArgs = mode === "working"
      ? ["HEAD"]
      : mode === "staged" ? ["--cached"]
        : mode === "base" ? [entry.baseSha] : [];
    const diffArgs = ["diff", "--no-color", ...modeArgs, ...pathArgs];
    const diffResult = await this.git(entry, diffArgs, 120_000);
    if (diffResult.code !== 0) {
      throw new Error(`Could not read git diff: ${cleanGitError(diffResult.stderr || diffResult.stdout, "git diff failed")}`);
    }
    let untracked: string[] = [];
    if (mode === "working" || mode === "base") {
      const status = await this.git(entry, ["status", "--porcelain", "-uall"], 30_000);
      if (status.code === 0) {
        untracked = status.stdout.split(/\r?\n/)
          .filter(line => line.startsWith("?? "))
          .map(line => line.slice(3).trim())
          .filter(Boolean)
          .filter(file => path === undefined || file === path || file.startsWith(`${path}/`));
      }
    }
    let diff = diffResult.stdout;
    const statResult = await this.git(entry, ["diff", "--stat", "--no-color", ...modeArgs, ...pathArgs], 60_000);
    let stat = statResult.code === 0 ? statResult.stdout : "";
    if (untracked.length > 0) {
      const extra = await this.untrackedPatch(entry, untracked);
      if (extra.diff !== "") {
        diff = diff.trim() === ""
          ? extra.diff
          : `${diff}${diff.endsWith("\n") ? "" : "\n"}${extra.diff}`;
      }
      if (extra.stat !== "") {
        if (stat.trim() === "") stat = extra.stat;
        else {
          const summaryPattern = /^\s*(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?\s*$/;
          const lines = stat.split(/\r?\n/);
          const summaryIndex = lines.findIndex(line => summaryPattern.test(line));
          const summaryMatch = summaryIndex >= 0 ? summaryPattern.exec(lines[summaryIndex]!) : null;
          const trackedRows = (summaryIndex >= 0 ? lines.slice(0, summaryIndex) : lines).filter(Boolean);
          const extraLines = extra.stat.split(/\r?\n/).filter(Boolean);
          const extraSummary = summaryPattern.exec(extraLines[extraLines.length - 1] ?? "");
          const extraRows = extraSummary ? extraLines.slice(0, -1) : extraLines;
          const trackedSummary = summaryMatch ? summaryPattern.exec(lines[summaryIndex]!) : null;
          const trackedFiles = Number(trackedSummary?.[1] ?? 0);
          const trackedInsertions = Number(trackedSummary?.[2] ?? 0);
          const trackedDeletions = Number(trackedSummary?.[3] ?? 0);
          const extraFiles = Number(extraSummary?.[1] ?? 0);
          const extraInsertions = Number(extraSummary?.[2] ?? 0);
          const extraDeletions = Number(extraSummary?.[3] ?? 0);
          const filesCount = trackedFiles + extraFiles;
          const ins = trackedInsertions + extraInsertions;
          const del = trackedDeletions + extraDeletions;
          const summary = ` ${filesCount} file${filesCount === 1 ? "" : "s"} changed`
            + (ins > 0 ? `, ${ins} insertion${ins === 1 ? "" : "s"}(+)` : "")
            + (del > 0 ? `, ${del} deletion${del === 1 ? "" : "s"}(-)` : "");
          stat = `${[...trackedRows, ...extraRows].join("\n")}\n${summary}\n`;
        }
      }
    }
    const filesResult = await this.git(entry, ["diff", "--name-only", "--no-color", ...modeArgs, ...pathArgs], 60_000);
    const trackedFiles = filesResult.code === 0
      ? filesResult.stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
      : [];
    const files = [...new Set([...trackedFiles, ...untracked])].sort();
    const maxBytes = Math.max(256, Math.min(5_000_000, input.maxBytes ?? 64 * 1024));
    let truncated = false;
    let bytes = Buffer.from(diff, "utf8");
    if (bytes.byteLength > maxBytes) {
      bytes = bytes.subarray(0, maxBytes);
      truncated = true;
      diff = `${bytes.toString("utf8")}\n… diff truncated at ${maxBytes} bytes\n`;
    } else diff = bytes.toString("utf8");
    return {
      repositoryId: entry.descriptor.id,
      repository: entry.descriptor.name,
      branch: entry.branch,
      mode,
      diff,
      stat,
      files,
      changed: files.length > 0 || diff.trim() !== "",
      truncated,
    };
  }

  createRepositoryReader(): RepositoryReader {
    const workspace = this;
    return {
      async listFiles(input: RepositoryListInput) {
        const entry = await workspace.activeEntry(input.repository, { implicit: true });
        const path = checkedRelative(input.path ?? "", true);
        const args = ["ls-files", "--cached", "--others", "--exclude-standard"];
        if (path !== undefined) args.push("--", path);
        const result = await workspace.git(entry, args);
        if (result.code !== 0) throw new Error(cleanGitError(result.stderr, "Could not list files."));
        const all = result.stdout.split(/\r?\n/).filter(line => line !== "").sort();
        return {
          repository: entry.descriptor.name,
          branch: entry.branch,
          commitSha: await workspace.headSha(entry),
          files: all.slice(0, LIST_LIMIT),
          truncated: all.length > LIST_LIMIT,
        };
      },

      async readFile(input: RepositoryReadInput) {
        const entry = await workspace.activeEntry(input.repository, { implicit: true });
        const path = checkedRelative(input.path, false)!;
        const absolute = await workspace.confine(entry.dir, path, true);
        const info = await stat(absolute);
        if (!info.isFile()) throw new Error(`“${path}” is not a file.`);
        if (info.size > MAX_FILE_BYTES) throw new Error(`File “${path}” is too large to read (${info.size} bytes; limit ${MAX_FILE_BYTES}).`);
        const bytes = await readFile(absolute);
        if (bytes.includes(0)) throw new Error(`“${path}” looks like a binary file and cannot be read as text.`);
        return {
          repository: entry.descriptor.name,
          branch: entry.branch,
          commitSha: await workspace.headSha(entry),
          path,
          content: bytes.toString("utf8"),
        };
      },

      async search(input: RepositorySearchInput) {
        const entry = await workspace.activeEntry(input.repository, { implicit: true });
        const query = input.query.trim();
        if (query === "" || query.length > 200 || query.includes("\0")) {
          throw new Error("Query must be 1–200 characters of literal text.");
        }
        const path = checkedRelative(input.path ?? "", true);
        const args = ["grep", "-n", "-I", "-F", "-i", "--no-color", "-e", query];
        if (path !== undefined) args.push("--", path);
        const result = await workspace.git(entry, args);
        if (result.code === 1) {
          return {
            repository: entry.descriptor.name, branch: entry.branch, commitSha: await workspace.headSha(entry),
            matches: [], truncated: false,
          };
        }
        if (result.code !== 0) throw new Error(cleanGitError(result.stderr, "Could not search the workspace."));
        const lines = result.stdout.split(/\r?\n/).filter(line => line !== "");
        return {
          repository: entry.descriptor.name,
          branch: entry.branch,
          commitSha: await workspace.headSha(entry),
          matches: lines.slice(0, SEARCH_LIMIT).map(line => line.slice(0, SEARCH_LINE_LIMIT)),
          truncated: lines.length > SEARCH_LIMIT,
        };
      },
    };
  }

  /** Resolves a tool's configured root (workspace-relative directory) to a confined absolute base. */
  private async fileBase(
    baseDir: string, root?: string | undefined, label = "Configured tool root directory",
  ): Promise<string> {
    const repoBase = await realpath(baseDir);
    const raw0 = root?.trim() ?? "";
    const raw = raw0 === "" || raw0 === "." || raw0 === "./" ? ""
      : raw0.startsWith("/") || raw0.startsWith("\\") ? raw0
        : raw0.replace(/^\.\/+/, "").replace(/\/+$/, "");
    if (raw === "") return repoBase;
    const rel = checkedFilePath(raw);
    let base: string;
    try {
      base = await this.confine(repoBase, rel, true);
    } catch {
      throw new Error(`${label} “${rel}” does not exist in the workspace.`);
    }
    const info = await stat(base);
    if (!info.isDirectory()) throw new Error(`${label} “${rel}” is not a directory.`);
    return base;
  }

  private async lstatOrNull(target: string): Promise<import("node:fs").Stats | null> {
    try {
      return await lstat(target);
    } catch (err) {
      if (isMissingPath(err)) return null;
      throw err;
    }
  }

  /** Walks/creates parent directories without following symlinks, then returns the target path. */
  private async writableTarget(base: string, rel: string, createParents: boolean): Promise<string> {
    const segments = rel.split("/");
    const fileName = segments.pop();
    if (fileName === undefined || fileName === "") throw new Error("A file path is required.");
    let current = base;
    for (const segment of segments) {
      const next = join(current, segment);
      let info;
      try {
        info = await lstat(next);
      } catch (err) {
        if (!isMissingPath(err)) throw err;
        if (!createParents) throw new Error(`Parent directory for “${rel}” does not exist.`);
        await mkdir(next);
        current = next;
        continue;
      }
      if (info.isSymbolicLink()) throw new Error("File tool path passes through a symbolic link.");
      if (!info.isDirectory()) throw new Error(`Parent path “${segment}” is not a directory.`);
      current = next;
    }
    return join(current, fileName);
  }

  async readArtifactFile(path: string, limit: number, root?: string | undefined) {
    const base = await this.fileBase(await this.workspaceDir(), root, "Agent root directory");
    const target = await this.confine(base, checkedFilePath(path), true);
    const info = await stat(target);
    if (!info.isFile() || info.size > limit) throw new Error("Choose a workspace file no larger than 50 MiB.");
    return readFile(target);
  }

  async writeArtifactFile(path: string, bytes: Buffer, root?: string | undefined) {
    const base = await this.fileBase(await this.workspaceDir(), root, "Agent root directory");
    const target = await this.writableTarget(base, checkedFilePath(path), true);
    await writeFile(target, bytes, { flag: "wx" });
  }

  private async readExistingText(target: string, rel: string): Promise<string> {
    const info = await stat(target);
    if (!info.isFile()) throw new Error(`“${rel}” is not a file.`);
    if (info.size > 16 * 1024 * 1024) throw new Error(`File “${rel}” is too large to read (${info.size} bytes).`);
    const bytes = await readFile(target);
    if (bytes.includes(0)) throw new Error(`“${rel}” looks like a binary file and cannot be read as text.`);
    return bytes.toString("utf8");
  }

  /** Workspace-scoped File I/O and ripgrep service injected into agent tools. */
  createWorkspaceFiles(): WorkspaceFiles {
    const workspace = this;
    return {
      async read(input: FileReadInput): Promise<FileReadResult> {
        const base = await workspace.fileBase(await workspace.workspaceDir(), input.root);
        const rel = checkedFilePath(input.path);
        const absolute = await workspace.confine(base, rel, true);
        const raw = await workspace.readExistingText(absolute, rel);
        const lines = raw.split(/\r?\n/);
        const totalLines = lines.length;
        const start = input.startLine ?? 1;
        const end = input.endLine ?? totalLines;
        if (!Number.isInteger(start) || start < 1) throw new Error("startLine must be a positive integer.");
        if (!Number.isInteger(end) || end < 1) throw new Error("endLine must be a positive integer.");
        if (end < start) throw new Error("endLine must be greater than or equal to startLine.");
        if (start > totalLines) throw new Error(`startLine ${start} is past the end of the file (${totalLines} lines).`);
        const from = start;
        const to = Math.min(end, totalLines);
        const selected = lines.slice(from - 1, to);
        let content = input.lineNumbers
          ? selected.map((line, index) => `${String(from + index).padStart(6)} | ${line}`).join("\n")
          : selected.join("\n");
        let truncated = false;
        const maxBytes = Math.max(1, Math.floor(input.maxBytes));
        if (Buffer.byteLength(content, "utf8") > maxBytes) {
          content = Buffer.from(content, "utf8").subarray(0, maxBytes).toString("utf8");
          truncated = true;
        }
        return {
          path: rel, content, startLine: from, endLine: to, totalLines,
          bytes: Buffer.byteLength(content, "utf8"), truncated,
        };
      },

      async create(input: FileCreateInput): Promise<FileMutationResult> {
        const base = await workspace.fileBase(await workspace.workspaceDir(), input.root);
        const rel = checkedFilePath(input.path);
        const bytes = Buffer.byteLength(input.content, "utf8");
        if (bytes > input.maxBytes) {
          throw new Error(`File content is ${bytes} bytes; the limit is ${input.maxBytes} bytes.`);
        }
        const target = await workspace.writableTarget(base, rel, input.createParents);
        const existing = await workspace.lstatOrNull(target);
        if (existing !== null) {
          throw new Error(`File “${rel}” already exists. Use write_file to overwrite it.`);
        }
        await writeFile(target, input.content, { encoding: "utf8", flag: "wx" });
        return { path: rel, bytes, created: true };
      },

      async write(input: FileWriteInput): Promise<FileMutationResult> {
        const base = await workspace.fileBase(await workspace.workspaceDir(), input.root);
        const rel = checkedFilePath(input.path);
        const bytes = Buffer.byteLength(input.content, "utf8");
        if (bytes > input.maxBytes) {
          throw new Error(`File content is ${bytes} bytes; the limit is ${input.maxBytes} bytes.`);
        }
        const target = await workspace.writableTarget(base, rel, input.createParents);
        const existing = await workspace.lstatOrNull(target);
        if (existing?.isSymbolicLink() === true) throw new Error("Refusing to write through a symbolic link.");
        if (existing?.isDirectory() === true) throw new Error(`“${rel}” is a directory, not a file.`);
        const created = existing === null;
        await writeFile(target, input.content, { encoding: "utf8" });
        return { path: rel, bytes, created };
      },

      async edit(input: FileEditInput): Promise<FileEditResult> {
        const base = await workspace.fileBase(await workspace.workspaceDir(), input.root);
        const rel = checkedFilePath(input.path);
        if (input.oldText === "") throw new Error("edit_file needs non-empty oldText.");
        const target = await workspace.writableTarget(base, rel, false);
        const existing = await workspace.lstatOrNull(target);
        if (existing === null) throw new Error(`File “${rel}” does not exist.`);
        if (existing.isSymbolicLink()) throw new Error("Refusing to edit a symbolic link.");
        if (!existing.isFile()) throw new Error(`“${rel}” is not a file.`);
        const content = await workspace.readExistingText(target, rel);
        const occurrences = content.split(input.oldText).length - 1;
        if (occurrences === 0) throw new Error(`oldText was not found in “${rel}”.`);
        if (occurrences > 1 && !input.replaceAll) {
          throw new Error(
            `oldText occurs ${occurrences} times in “${rel}”. Include more surrounding context or set replaceAll=true.`,
          );
        }
        let updated: string;
        if (input.replaceAll) {
          updated = content.split(input.oldText).join(input.newText);
        } else {
          const index = content.indexOf(input.oldText);
          updated = content.slice(0, index) + input.newText + content.slice(index + input.oldText.length);
        }
        const bytes = Buffer.byteLength(updated, "utf8");
        if (bytes > input.maxBytes) {
          throw new Error(`Edited file would be ${bytes} bytes; the limit is ${input.maxBytes} bytes.`);
        }
        await writeFile(target, updated, { encoding: "utf8" });
        return { path: rel, replacements: input.replaceAll ? occurrences : 1, bytes };
      },

      async delete(input: FileDeleteInput): Promise<FileDeleteResult> {
        const base = await workspace.fileBase(await workspace.workspaceDir(), input.root);
        const rel = checkedFilePath(input.path);
        const target = await workspace.writableTarget(base, rel, false);
        const existing = await workspace.lstatOrNull(target);
        if (existing === null) throw new Error(`File “${rel}” does not exist.`);
        if (existing.isSymbolicLink()) throw new Error("Refusing to delete a symbolic link.");
        if (existing.isDirectory()) {
          if (!input.allowDirectories) {
            throw new Error(`“${rel}” is a directory; recursive directory deletion is disabled in this tool's settings.`);
          }
          await rm(target, { recursive: true, force: false });
          return { path: rel, type: "directory" };
        }
        if (!existing.isFile()) throw new Error(`“${rel}” is not a regular file.`);
        await rm(target, { force: false });
        return { path: rel, type: "file" };
      },

      async list(input: FileListInput): Promise<FileListResult> {
        const base = await workspace.fileBase(await workspace.workspaceDir(), input.root);
        const rel = input.path?.trim() ? checkedFilePath(input.path.trim()) : "";
        const start = rel === "" ? base : await workspace.confine(base, rel, true);
        const info = await stat(start);
        if (!info.isDirectory()) throw new Error(`“${rel}” is not a directory.`);
        const entries: FileListEntry[] = [];
        let truncated = false;
        const add = (path: string, type: FileListEntry["type"]): void => {
          if (entries.length >= input.maxEntries) { truncated = true; return; }
          entries.push({ path, type });
        };
        const walk = async (dirAbs: string, relPath: string): Promise<void> => {
          if (truncated) return;
          let dirents;
          try { dirents = await readdir(dirAbs, { withFileTypes: true }); }
          catch { return; }
          dirents.sort((a, b) => a.name.localeCompare(b.name));
          for (const dirent of dirents) {
            if (truncated) return;
            if (dirent.name === ".git") continue;
            const childRel = relPath === "" ? dirent.name : `${relPath}/${dirent.name}`;
            const abs = join(dirAbs, dirent.name);
            let entryInfo;
            try { entryInfo = await lstat(abs); } catch { continue; }
            const type: FileListEntry["type"] = entryInfo.isSymbolicLink()
              ? "symlink" : entryInfo.isDirectory() ? "directory" : entryInfo.isFile() ? "file" : "other";
            if (type === "directory") {
              if (input.includeDirectories) add(childRel, "directory");
              if (input.recursive && !truncated) await walk(abs, childRel);
            } else {
              add(childRel, type);
            }
          }
        };
        await walk(start, rel);
        return { path: rel === "" ? "." : rel, entries, truncated };
      },

      async grep(input: GrepInput): Promise<GrepResult> {
        const base = await workspace.fileBase(await workspace.workspaceDir(), input.root);
        return workspace.runRipgrep(base, input);
      },
    };
  }

  private async runRipgrep(base: string, input: GrepInput): Promise<GrepResult> {
    const pattern = input.pattern;
    if (pattern === "" || pattern.length > 1000 || pattern.includes("\0")) {
      throw new Error("Grep pattern must be 1–1000 characters without NUL bytes.");
    }
    let searchPath: string | undefined;
    if (input.path !== undefined && input.path.trim() !== "") {
      const rel = checkedFilePath(input.path.trim());
      const real = await this.confine(base, rel, true);
      const relToBase = relative(base, real);
      searchPath = relToBase === "" ? "." : `./${relToBase}`;
    }
    const args = ["--json", "--color=never", "--no-heading"];
    if (input.fixedStrings) args.push("--fixed-strings");
    if (!input.caseSensitive) args.push("--ignore-case");
    if (!input.respectGitignore) args.push("--no-ignore");
    const glob = input.glob?.trim() ?? "";
    if (glob !== "") args.push("--glob", glob);
    args.push("-e", pattern);
    if (searchPath !== undefined) args.push(searchPath);
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH ?? "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
      HOME: process.env.HOME ?? "/tmp",
      TMPDIR: process.env.TMPDIR ?? "/tmp",
      LANG: process.env.LANG ?? "C.UTF-8",
      LC_ALL: process.env.LC_ALL ?? "C.UTF-8",
    };
    const maxResults = Math.max(1, Math.min(1000, Math.round(input.maxResults)));
    return new Promise<GrepResult>((resolvePromise, reject) => {
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn("rg", args, { cwd: base, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      } catch (err) {
        reject(err instanceof Error ? err : new Error("Could not start ripgrep."));
        return;
      }
      const matches: GrepMatch[] = [];
      let truncated = false;
      let timedOut = false;
      let settled = false;
      let stdoutBuffer = "";
      let stderrText = "";
      let timer: NodeJS.Timeout | undefined;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        if (timer !== undefined) clearTimeout(timer);
        fn();
      };
      const processLine = (line: string): void => {
        if (truncated || line.trim() === "") return;
        let parsed: unknown;
        try { parsed = JSON.parse(line); }
        catch { return; }
        const event = parsed as {
          type?: unknown;
          data?: {
            path?: { text?: unknown };
            lines?: { text?: unknown };
            line_number?: unknown;
            submatches?: { start?: unknown }[];
          };
        };
        if (event.type !== "match") return;
        if (matches.length >= maxResults) {
          truncated = true;
          try { child?.kill("SIGKILL"); } catch { /* already gone */ }
          return;
        }
        const data = event.data ?? {};
        const rawPath = typeof data.path?.text === "string" ? data.path.text : "";
        const path = rawPath.startsWith("./") ? rawPath.slice(2) : rawPath;
        const lineNumber = typeof data.line_number === "number" ? data.line_number : 0;
        const startByte = data.submatches?.[0]?.start;
        const column = typeof startByte === "number" ? startByte + 1 : 1;
        const rawLine = typeof data.lines?.text === "string" ? data.lines.text : "";
        const text = rawLine.replace(/\r?\n$/, "");
        matches.push({
          path, line: lineNumber, column,
          text: text.length > 2000 ? `${text.slice(0, 2000)}…` : text,
        });
      };
      timer = setTimeout(() => {
        if (settled) return;
        timedOut = true;
        try { child.kill("SIGKILL"); } catch { /* already gone */ }
      }, 30_000);
      timer.unref?.();
      child.stdout?.setEncoding("utf8");
      child.stdout?.on("data", (chunk: string) => {
        if (truncated) return;
        stdoutBuffer += chunk;
        let newline = stdoutBuffer.indexOf("\n");
        while (newline >= 0) {
          const line = stdoutBuffer.slice(0, newline);
          stdoutBuffer = stdoutBuffer.slice(newline + 1);
          processLine(line);
          if (truncated) break;
          newline = stdoutBuffer.indexOf("\n");
        }
      });
      child.stderr?.setEncoding("utf8");
      child.stderr?.on("data", (chunk: string) => {
        if (stderrText.length < 8192) stderrText = `${stderrText}${chunk}`.slice(0, 8192);
      });
      child.on("error", err => {
        const code = (err as NodeJS.ErrnoException).code;
        finish(() => reject(new Error(
          code === "ENOENT"
            ? "Grep requires ripgrep (rg), but it is not installed in this runner image."
            : `Could not start ripgrep: ${err.message}`,
        )));
      });
      child.on("close", code => {
        if (!truncated && stdoutBuffer.trim() !== "") processLine(stdoutBuffer);
        if (truncated) {
          finish(() => resolvePromise({ pattern, path: input.path ?? "", matches, truncated: true }));
          return;
        }
        if (timedOut) {
          finish(() => reject(new Error("Grep timed out after 30s.")));
          return;
        }
        if (code !== 0 && code !== 1) {
          const detail = stderrText.replace(/\u001b\[[0-9;]*m/g, "").trim();
          finish(() => reject(new Error(detail === "" ? `ripgrep exited with code ${code ?? 1}.` : `ripgrep failed: ${detail.slice(0, 600)}`)));
          return;
        }
        finish(() => resolvePromise({ pattern, path: input.path ?? "", matches, truncated: false }));
      });
    });
  }

  /** Collects the working-tree diff and changed files; uploads the patch artifact when non-empty. */
  async collectSummary(): Promise<WorkspaceSummary> {
    if (this.entries.size === 0) return {};
    const entry = (this.defaultRepoId === null ? undefined : this.entries.get(this.defaultRepoId))
      ?? this.entries.values().next().value as RepoEntry | undefined;
    if (entry === undefined) return {};
    const status = await this.git(entry, ["status", "--porcelain", "-uall"], 30_000);
    const statusLines = status.code === 0 ? status.stdout.split(/\r?\n/).filter(line => line.trim() !== "") : [];
    const untracked = statusLines
      .filter(line => line.startsWith("?? "))
      .map(line => line.slice(3).trim())
      .filter(Boolean);
    const diffNames = await this.git(entry, ["diff", "--name-only", entry.baseSha], 60_000);
    const changed = new Set<string>();
    if (diffNames.code === 0) {
      for (const line of diffNames.stdout.split(/\r?\n/)) if (line.trim() !== "") changed.add(line.trim());
    }
    for (const path of untracked) changed.add(path);
    const changedFiles = [...changed].sort().slice(0, 2_000);
    const headSha = await this.headSha(entry);
    const diff = await this.git(entry, ["diff", "--no-color", entry.baseSha], 60_000);
    let diffText = diff.code === 0 ? diff.stdout : "";
    if (untracked.length > 0) {
      const extra = await this.untrackedPatch(entry, untracked);
      if (extra.diff !== "") {
        diffText = diffText.trim() === ""
          ? extra.diff
          : `${diffText}${diffText.endsWith("\n") ? "" : "\n"}${extra.diff}`;
      }
    }
    let diffArtifactId: string | undefined;
    if (diffText.trim() !== "") {
      let bytes = Buffer.from(diffText, "utf8");
      let note = "";
      if (bytes.byteLength > MAX_PATCH_BYTES) {
        bytes = bytes.subarray(0, MAX_PATCH_BYTES);
        note = "\n… diff truncated at 5 MiB\n";
      }
      const content = `${bytes.toString("utf8")}${note}`;
      try {
        const uploaded = await this.client.uploadArtifact({
          kind: "workspace.diff",
          name: `run-${this.snapshot.runNumber}.patch`,
          contentType: "text/x-diff",
          data: Buffer.from(content, "utf8").toString("base64"),
        });
        diffArtifactId = uploaded.id;
      } catch (err) {
        console.error("Workspace diff artifact upload failed:", err instanceof Error ? err.message : err);
      }
    }
    return {
      repositoryId: entry.descriptor.id,
      repositoryName: entry.descriptor.name,
      baseSha: entry.baseSha,
      branch: entry.branch,
      headSha,
      changedFiles,
      ...(diffArtifactId !== undefined ? { diffArtifactId } : {}),
      dirty: changedFiles.length > 0 || headSha !== entry.baseSha,
    };
  }
}
