import { z } from "zod";

/**
 * Repository connectors and their locally cached branches.
 *
 * A connector belongs to one project, points at an HTTPS git remote and optionally references a
 * write-only secret from that project or its organization. The server maintains a bare mirror
 * cache; every selected branch is kept up to date on a schedule and on demand. Agents read code
 * from that cache by repository name and tracked branch, never from a host working tree.
 */

export const repositoryProviders = ["github", "gitlab", "bitbucket", "generic"] as const;
export type RepositoryProvider = (typeof repositoryProviders)[number];

export const REPOSITORY_PROVIDER_LABELS: Record<RepositoryProvider, string> = {
  github: "GitHub",
  gitlab: "GitLab",
  bitbucket: "Bitbucket",
  generic: "Generic Git",
};

/** Default HTTPS username for token authentication when the connector does not name one. */
export const REPOSITORY_DEFAULT_USERNAMES: Record<RepositoryProvider, string> = {
  github: "x-access-token",
  gitlab: "oauth2",
  bitbucket: "x-token-auth",
  generic: "git",
};

export const repositoryNameSchema = z.string().trim().min(1).max(100);

/** HTTPS (or self-hosted HTTP) clone URL with no embedded credentials or query tricks. */
export const repositoryUrlSchema = z.string().trim().min(1).max(2048).refine((value) => {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:")
      && url.username === "" && url.password === ""
      && url.search === "" && url.hash === "";
  } catch {
    return false;
  }
}, "use an http(s) clone URL without embedded credentials, query or hash");

export const repositoryAuthUsernameSchema = z.string().trim().max(100).regex(/^[A-Za-z0-9._@-]*$/, "letters, digits, ., _, @ and - only");

/** Conservative branch-name check; git still remains the authority on what exists. */
export function isValidBranchName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._/-]{0,254}$/.test(name)
    && !name.includes("..") && !name.includes("//") && !name.includes("@{")
    && !name.endsWith("/") && !name.endsWith(".") && !name.endsWith(".lock");
}

export const repositoryBranchNameSchema = z.string().trim().min(1).max(255)
  .refine(isValidBranchName, "not a valid git branch name");

export const createRepositoryRequestSchema = z.object({
  name: repositoryNameSchema,
  description: z.string().trim().max(500).optional(),
  provider: z.enum(repositoryProviders).default("generic"),
  url: repositoryUrlSchema,
  authUsername: repositoryAuthUsernameSchema.optional(),
  /** A project or organization secret holding a token/password; omit for public repositories. */
  secretId: z.uuid().nullable().optional(),
  defaultBranch: repositoryBranchNameSchema,
});
export type CreateRepositoryRequest = z.infer<typeof createRepositoryRequestSchema>;

export const updateRepositoryRequestSchema = z.object({
  name: repositoryNameSchema.optional(),
  description: z.string().trim().max(500).optional(),
  provider: z.enum(repositoryProviders).optional(),
  url: repositoryUrlSchema.optional(),
  /** Send null to clear. */
  authUsername: repositoryAuthUsernameSchema.nullable().optional(),
  /** Send null to clear; omit to keep the current secret. */
  secretId: z.uuid().nullable().optional(),
  defaultBranch: repositoryBranchNameSchema.optional(),
}).refine((v) => Object.keys(v).length > 0, "at least one field required");
export type UpdateRepositoryRequest = z.infer<typeof updateRepositoryRequestSchema>;

export const discoverRepositoryBranchesRequestSchema = z.object({
  provider: z.enum(repositoryProviders).default("generic"),
  url: repositoryUrlSchema,
  authUsername: repositoryAuthUsernameSchema.optional(),
  secretId: z.uuid().nullable().optional(),
});
export type DiscoverRepositoryBranchesRequest = z.infer<typeof discoverRepositoryBranchesRequestSchema>;

export const remoteBranchesResponseSchema = z.object({
  branches: z.array(z.string()),
  defaultBranch: z.string().nullable(),
});
export type RemoteBranchesResponse = z.infer<typeof remoteBranchesResponseSchema>;

export const setRepositoryBranchesRequestSchema = z.object({
  branches: z.array(repositoryBranchNameSchema).min(1).max(200).refine(
    (names) => new Set(names).size === names.length,
    "branch names must be unique",
  ),
});
export type SetRepositoryBranchesRequest = z.infer<typeof setRepositoryBranchesRequestSchema>;

export const repositorySyncStatuses = ["pending", "synced", "error"] as const;
export type RepositorySyncStatus = (typeof repositorySyncStatuses)[number];

export const repositoryBranchSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
  /** Tip of the cached branch; null until the first successful sync. */
  lastCommitSha: z.string().nullable(),
  lastSyncedAt: z.iso.datetime().nullable(),
  syncStatus: z.enum(repositorySyncStatuses),
  syncError: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type RepositoryBranch = z.infer<typeof repositoryBranchSchema>;

/** A branch pushed into the local mirror cache by a pipeline run. */
export const repositoryRunBranchSchema = z.object({
  /** Short ref under `refs/heads/`, e.g. `flowistry/runs/<runId>/flowistry/run-25`. */
  ref: z.string(),
  /** Branch name as created inside the run workspace, e.g. `flowistry/run-25`. */
  name: z.string(),
  /** Run that pushed this branch. */
  runId: z.string(),
  commitSha: z.string(),
  committedAt: z.string().nullable(),
});
export type RepositoryRunBranch = z.infer<typeof repositoryRunBranchSchema>;

export const repositorySchema = z.object({
  id: z.string(),
  orgId: z.string(),
  projectId: z.string(),
  name: z.string(),
  description: z.string(),
  provider: z.enum(repositoryProviders),
  url: z.string(),
  authUsername: z.string().nullable(),
  secretId: z.string().nullable(),
  defaultBranch: z.string(),
  branches: z.array(repositoryBranchSchema),
  /** Read-only branches kept in the mirror namespace by pipeline runs. */
  runBranches: z.array(repositoryRunBranchSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Repository = z.infer<typeof repositorySchema>;

export const repositorySyncResponseSchema = z.object({
  repository: repositorySchema,
  /** Fatal sync error, or the first branch error; branch rows carry their own detail. */
  error: z.string().nullable(),
});
export type RepositorySyncResponse = z.infer<typeof repositorySyncResponseSchema>;

// ---------------------------------------------------------------------------
// Code browsing over the local mirror cache (read-only)
// ---------------------------------------------------------------------------

export const repositoryTreeEntryTypes = ["directory", "file", "symlink", "submodule"] as const;
export type RepositoryTreeEntryType = (typeof repositoryTreeEntryTypes)[number];

export const repositoryTreeEntrySchema = z.object({
  name: z.string(),
  path: z.string(),
  type: z.enum(repositoryTreeEntryTypes),
  /** Bytes for regular files; null for directories and submodules. */
  size: z.number().int().nonnegative().nullable(),
});
export type RepositoryTreeEntry = z.infer<typeof repositoryTreeEntrySchema>;

export const repositoryTreeResponseSchema = z.object({
  repository: z.string(),
  branch: z.string(),
  commitSha: z.string(),
  path: z.string(),
  entries: z.array(repositoryTreeEntrySchema),
  total: z.number().int().nonnegative(),
  more: z.boolean(),
});
export type RepositoryTreeResponse = z.infer<typeof repositoryTreeResponseSchema>;

export const repositoryFileResponseSchema = z.object({
  repository: z.string(),
  branch: z.string(),
  commitSha: z.string(),
  path: z.string(),
  size: z.number().int().nonnegative(),
  text: z.string().nullable(),
  unavailable: z.string().nullable(),
  symlink: z.boolean(),
  lfs: z.boolean(),
});
export type RepositoryFileResponse = z.infer<typeof repositoryFileResponseSchema>;

export const repositorySearchModes = ["name", "content"] as const;
export type RepositorySearchMode = (typeof repositorySearchModes)[number];

export const repositorySearchResultSchema = z.object({
  path: z.string(),
  line: z.number().int().positive().nullable(),
  text: z.string().nullable(),
});
export type RepositorySearchResult = z.infer<typeof repositorySearchResultSchema>;

export const repositorySearchResponseSchema = z.object({
  repository: z.string(),
  branch: z.string(),
  commitSha: z.string(),
  query: z.string(),
  mode: z.enum(repositorySearchModes),
  results: z.array(repositorySearchResultSchema),
  total: z.number().int().nonnegative(),
  more: z.boolean(),
});
export type RepositorySearchResponse = z.infer<typeof repositorySearchResponseSchema>;
