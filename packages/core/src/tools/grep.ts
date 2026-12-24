import type { ToolDefinition, ToolSettingField } from "./types.js";

const rootSetting: ToolSettingField = {
  key: "root", label: "Root directory", type: "string", defaultValue: "",
  placeholder: "Repository root",
  description: "Optional repository-relative directory used as the base for this tool. Leave empty for the repository root.",
};

export const grepTool = {
  kind: "grep",
  name: "grep",
  group: "files",
  icon: "search",
  label: "Grep",
  hint: "Searches workspace files with the runner's ripgrep.",
  description:
    "Search files in the job workspace using ripgrep. pattern is a regular expression unless fixedStrings "
    + "is true. Paths are relative to the configured root directory. Respects .gitignore by default, skips "
    + "hidden files and .git, and returns structured line matches { path, line, column, text }. Optional path, "
    + "glob, caseSensitive, fixedStrings and maxResults override the tool settings.",
  parameters: {
    type: "object",
    properties: {
      pattern: { type: "string", description: "Search pattern (regular expression unless fixedStrings is true)." },
      path: { type: "string", description: "Optional file or directory path relative to the configured root." },
      glob: { type: "string", description: "Optional ripgrep glob filter, e.g. src/**/*.ts." },
      caseSensitive: { type: "boolean", description: "Override whether matching is case sensitive." },
      fixedStrings: { type: "boolean", description: "Treat pattern as literal text instead of a regular expression." },
      maxResults: { type: "number", description: "Maximum matches to return (overrides the tool setting)." },
    },
    required: ["pattern"],
  },
  settings: [
    rootSetting,
    {
      key: "glob", label: "Default glob", type: "string", defaultValue: "",
      placeholder: "e.g. src/**/*.ts", maxLength: 500,
      description: "Optional ripgrep --glob filter applied when the model does not pass one.",
    },
    {
      key: "caseSensitive", label: "Case sensitive by default", type: "boolean", defaultValue: false,
      description: "Whether matching is case sensitive unless the model overrides it.",
    },
    {
      key: "fixedStrings", label: "Literal search by default", type: "boolean", defaultValue: false,
      description: "Treat patterns as fixed strings instead of regular expressions unless overridden.",
    },
    {
      key: "respectGitignore", label: "Respect .gitignore", type: "boolean", defaultValue: true,
      description: "Skip files ignored by git when enabled; use --no-ignore semantics when disabled.",
    },
    {
      key: "maxResults", label: "Maximum results", type: "number", defaultValue: 100,
      min: 1, max: 1000, step: 1, description: "Maximum number of matching lines returned.",
    },
  ],
  service: "files",
} satisfies ToolDefinition;
