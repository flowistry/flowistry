import type { ToolDefinition } from "./types.js";

export const repositoryReadFileTool = {
  kind: "repository.read_file",
  name: "read_repository_file",
  group: "repositories",
  icon: "fileCode",
  label: "Read repository file",
  hint: "Reads one text file from a cached tracked branch.",
  description:
    "Read a text file from a connected repository's locally cached, up-to-date tracked branch. "
    + "Returns { repository, branch, commitSha, path, content }. Binary and oversized files are rejected.",
  parameters: {
    type: "object",
    properties: {
      repository: { type: "string", description: "Repository name or id; omit if the project has one connector." },
      branch: { type: "string", description: "Tracked branch name; omit for the repository default branch." },
      path: { type: "string", description: "Repository-relative file path, e.g. src/index.ts." },
    },
    required: ["path"],
  },
  service: "repository",
} satisfies ToolDefinition;
