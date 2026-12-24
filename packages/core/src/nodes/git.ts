import { z } from "zod";
import { dynamicTextSchema } from "../dynamic.js";
import type { NodeDefinition } from "./types.js";

/** How a Git node picks its repository: a project list, literal text, or an expression. */
export const gitRepositoryModes = ["list", "text", "expression"] as const;
export type GitRepositoryMode = typeof gitRepositoryModes[number];

/** How a Git diff node reads the workspace diff. */
export const gitDiffModes = ["working", "staged", "unstaged", "base"] as const;
export type GitDiffMode = typeof gitDiffModes[number];

export const GIT_DIFF_MODE_LABELS: Record<GitDiffMode, string> = {
  working: "Working tree (all changes vs HEAD)",
  staged: "Staged changes",
  unstaged: "Unstaged changes",
  base: "Changes since run base",
};

const repositoryConfig = z.string().max(200).optional();
const repositoryModeConfig = z.enum(gitRepositoryModes).optional();
const branchConfig = z.string().max(255).optional();
const diffModeConfig = z.enum(gitDiffModes).optional();
const maxDiffBytesConfig = z.number().int().min(256).max(5_000_000).optional();

/**
 * Clones a connected project repository from Flowistry's local bare mirror cache (full history)
 * into the job workspace and creates the run's work branch. The runner never talks to the
 * upstream remote or receives its credentials.
 */
export const gitCloneNode = {
  kind: "git.clone",
  label: "Clone repository",
  group: "git",
  icon: "merge",
  accent: "cyan",
  hint: "Clones a cached source branch into the run home or a chosen subfolder. Blank uses the repository default.",
  inputs: ["repository", "destination", "sourceBranch"],
  requiredInputs: [],
  outputs: ["repository", "repositoryId", "directory", "branch", "commit"],
  config: { repositoryMode: repositoryModeConfig, repository: repositoryConfig },
} satisfies NodeDefinition;

/**
 * Stages all workspace changes and commits them, optionally creating or switching to a local
 * branch first. The message is a template field so an upstream LLM or ticket can supply it.
 */
export const gitCommitNode = {
  kind: "git.commit",
  label: "Commit changes",
  group: "git",
  icon: "edit",
  accent: "indigo",
  hint: "Stages workspace changes, optionally creates or switches branches, and commits them.",
  inputs: ["message", "repository", "branch"],
  requiredInputs: ["message"],
  outputs: ["commit", "branch", "changed"],
  dynamicFields: [
    { key: "message", label: "Commit message", multiline: true },
  ],
  portType: (_node, port) => port === "changed" ? "boolean" : undefined,
  config: {
    repositoryMode: repositoryModeConfig,
    repository: repositoryConfig,
    branch: branchConfig,
    message: dynamicTextSchema.optional(),
  },
} satisfies NodeDefinition;

/**
 * Returns the repository's working tree, staged, unstaged or run-base diff. The diff is clipped
 * to `maxOutputBytes` (default 64 KiB) so large changes do not overwhelm the run trace; the full
 * diff artifact is still uploaded by the workspace summary at the end of the run.
 */
export const gitDiffNode = {
  kind: "git.diff",
  label: "Git diff",
  group: "git",
  icon: "eye",
  accent: "cyan",
  hint: "Reads the workspace diff (plus stat and changed files) for the selected repository.",
  inputs: ["repository", "path"],
  requiredInputs: [],
  outputs: ["repository", "diff", "stat", "files", "changed", "truncated"],
  portType: (_node, port) => port === "files" ? "json" : port === "changed" || port === "truncated" ? "boolean" : undefined,
  config: {
    repositoryMode: repositoryModeConfig,
    repository: repositoryConfig,
    diffMode: diffModeConfig,
    maxOutputBytes: maxDiffBytesConfig,
  },
} satisfies NodeDefinition;

export const gitMergeNode = {
  kind: "git.merge",
  label: "Git Merge",
  group: "git",
  icon: "merge",
  accent: "indigo",
  hint: "Merges a source branch into a target branch in the workspace and routes conflicts separately.",
  inputs: ["repository", "sourceBranch", "targetBranch"],
  requiredInputs: [],
  flowBranches: ["success", "conflict"],
  outputs: ["success", "conflict", "repository", "sourceBranch", "targetBranch", "branch", "commit", "conflictedFiles"],
  portType: (_node, port) => port === "conflictedFiles" ? "json"
    : port === "success" || port === "conflict" ? "boolean" : undefined,
  config: { repositoryMode: repositoryModeConfig, repository: repositoryConfig },
} satisfies NodeDefinition;

/**
 * Pushes a local branch to Flowistry's local mirror under the run-scoped namespace
 * (`refs/heads/flowistry/runs/<runId>/...`). Repository sync preserves this namespace, and the
 * upstream remote is never touched.
 */
export const gitPushNode = {
  kind: "git.push",
  label: "Push branch to cache",
  group: "git",
  icon: "run",
  accent: "emerald",
  hint: "Pushes a local branch into Flowistry's repository cache under this run's namespace.",
  inputs: ["repository", "branch"],
  requiredInputs: [],
  outputs: ["repository", "branch", "ref", "commit"],
  config: {
    repositoryMode: repositoryModeConfig,
    repository: repositoryConfig,
    branch: branchConfig,
  },
} satisfies NodeDefinition;

/**
 * Pushes the current branch through the Flowistry server to the repository's upstream remote.
 * The requested branch name is the destination upstream branch; the server performs the push
 * with the repository credential resolved from the project secret store.
 */
export const gitPushUpstreamNode = {
  kind: "git.push_upstream",
  label: "Push branch upstream",
  group: "git",
  icon: "zap",
  accent: "violet",
  hint: "Pushes the current branch to the upstream remote through the server, to the named branch.",
  inputs: ["repository", "branch"],
  requiredInputs: [],
  outputs: ["repository", "branch", "ref", "commit"],
  config: {
    repositoryMode: repositoryModeConfig,
    repository: repositoryConfig,
    branch: branchConfig,
  },
} satisfies NodeDefinition;
