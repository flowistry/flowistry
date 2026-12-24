import type { GraphNode } from "@flowistry/core";
import type { NodeContext, Ports } from "./types.js";
import { missingGitClone, missingGitCommit, missingGitDiff, missingGitMerge, missingGitPush } from "./types.js";

/** Resolves the repository reference selected in the node popup (List/Text/Expression). */
function repositoryRef(node: GraphNode, inputs: Ports): string | undefined {
  const mode = node.repositoryMode ?? "text";
  if (mode === "expression") return inputs.repository?.trim() || undefined;
  return node.repository?.trim() || inputs.repository?.trim() || undefined;
}

/** Clones a connected repository's local mirror into the workspace and reports its checkout. */
export async function gitClone({ node, inputs, data }: NodeContext): Promise<Ports> {
  const repository = repositoryRef(node, inputs);
  const directory = inputs.destination?.trim() || undefined;
  const sourceBranch = inputs.sourceBranch?.trim();
  const result = await (data.cloneRepository ?? missingGitClone)({ repository, directory, ...(sourceBranch && { sourceBranch }) });
  return {
    repository: result.repository,
    repositoryId: result.repositoryId,
    directory: result.directory,
    branch: result.branch,
    commit: result.commit,
  };
}

/** Stages workspace changes, switches/creates the requested branch, and commits them. */
export async function gitCommit({ node, inputs, data }: NodeContext): Promise<Ports> {
  const message = (inputs.message ?? "").trim();
  if (message === "") throw new Error("Commit changes needs a commit message.");
  const repository = repositoryRef(node, inputs);
  const branch = inputs.branch?.trim() || node.branch?.trim() || undefined;
  const result = await (data.commitChanges ?? missingGitCommit)({ repository, message, branch });
  return {
    commit: result.commit,
    branch: result.branch,
    changed: String(result.changed),
  };
}

/** Only the selected connector is emitted. Operational failures propagate as node errors. */
export async function gitMerge({ node, inputs, data }: NodeContext): Promise<Ports> {
  const result = await (data.mergeBranches ?? missingGitMerge)({
    repository: repositoryRef(node, inputs),
    sourceBranch: inputs.sourceBranch?.trim() || undefined,
    targetBranch: inputs.targetBranch?.trim() || undefined,
  });
  return {
    [result.conflictedFiles.length === 0 ? "success" : "conflict"]: "true",
    repository: result.repository,
    sourceBranch: result.sourceBranch,
    targetBranch: result.targetBranch,
    branch: result.targetBranch,
    commit: result.commit,
    conflictedFiles: JSON.stringify(result.conflictedFiles),
  };
}

/** Reads the workspace diff, stat and changed files for the selected repository. */
export async function gitDiff({ node, inputs, data }: NodeContext): Promise<Ports> {
  const repository = repositoryRef(node, inputs);
  const mode = node.diffMode ?? "working";
  const path = inputs.path?.trim() || undefined;
  const result = await (data.diffRepository ?? missingGitDiff)({
    repository,
    mode,
    ...(path !== undefined ? { path } : {}),
    ...(node.maxOutputBytes !== undefined ? { maxBytes: node.maxOutputBytes } : {}),
  });
  return {
    repository: result.repository,
    diff: result.diff,
    stat: result.stat,
    files: JSON.stringify(result.files),
    changed: String(result.changed),
    truncated: String(result.truncated),
  };
}

/** Pushes a local branch to the run-scoped namespace in Flowistry's local mirror cache. */
export async function gitPush({ node, inputs, data }: NodeContext): Promise<Ports> {
  const repository = repositoryRef(node, inputs);
  const branch = inputs.branch?.trim() || node.branch?.trim() || undefined;
  const result = await (data.pushBranch ?? missingGitPush)({ repository, branch });
  return {
    repository: result.repository,
    branch: result.branch,
    ref: result.ref,
    commit: result.commit,
  };
}

/** Pushes the current branch through the server to the upstream remote's named branch. */
export async function gitPushUpstream({ node, inputs, data }: NodeContext): Promise<Ports> {
  const repository = repositoryRef(node, inputs);
  const branch = inputs.branch?.trim() || node.branch?.trim() || undefined;
  const result = await (data.pushUpstream ?? missingGitPush)({ repository, branch });
  return {
    repository: result.repository,
    branch: result.branch,
    ref: result.ref,
    commit: result.commit,
  };
}
