import type { ToolDefinition } from "./types.js";

export const repositoryListFilesTool = {
  kind: "repository.list_files",
  name: "list_repository_files",
  group: "repositories",
  icon: "folderTree",
  label: "List repository files",
  hint: "Lists cached files on a tracked branch, optionally under a path.",
  description:
    "List files in a connected repository from the locally cached, up-to-date tracked branch. "
    + "Omit repository when the project has only one connector. Returns { repository, branch, commitSha, files, truncated }.",
  parameters: {
    type: "object",
    properties: {
      repository: { type: "string", description: "Repository name or id; omit if the project has one connector." },
      branch: { type: "string", description: "Tracked branch name; omit for the repository default branch." },
      path: { type: "string", description: "Optional directory or path prefix to narrow the listing." },
    },
  },
  service: "repository",
} satisfies ToolDefinition;
