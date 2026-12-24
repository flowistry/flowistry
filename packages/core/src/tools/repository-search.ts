import type { ToolDefinition } from "./types.js";

export const repositorySearchTool = {
  kind: "repository.search",
  name: "search_repository",
  group: "repositories",
  icon: "search",
  label: "Search repository",
  hint: "Searches cached tracked branch text for a literal string.",
  description:
    "Search files in a connected repository's locally cached, up-to-date tracked branch for a literal "
    + "string (case-insensitive). Optionally narrow to a path. Returns { repository, branch, commitSha, matches, truncated }.",
  parameters: {
    type: "object",
    properties: {
      repository: { type: "string", description: "Repository name or id; omit if the project has one connector." },
      branch: { type: "string", description: "Tracked branch name; omit for the repository default branch." },
      query: { type: "string", description: "Literal text to find; not a regular expression." },
      path: { type: "string", description: "Optional directory or file path to limit the search." },
    },
    required: ["query"],
  },
  service: "repository",
} satisfies ToolDefinition;
