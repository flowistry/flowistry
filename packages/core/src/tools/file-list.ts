import type { ToolDefinition, ToolSettingField } from "./types.js";

const rootSetting: ToolSettingField = {
  key: "root", label: "Root directory", type: "string", defaultValue: "",
  placeholder: "Repository root",
  description: "Optional repository-relative directory used as the base for this tool. Leave empty for the repository root.",
};

export const fileListTool = {
  kind: "file.list",
  name: "list_files",
  group: "files",
  icon: "folder",
  label: "List files",
  hint: "Lists workspace files and directories, including untracked files.",
  description:
    "List files and directories inside the job's repository workspace (including untracked files, "
    + "excluding .git). Paths are relative to the configured root directory. Set recursive=true to walk "
    + "subdirectories. Returns { path, entries: [{ path, type }], truncated }.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "Directory to list, relative to the configured root; omit for the root." },
      recursive: { type: "boolean", description: "Walk subdirectories recursively; default false." },
    },
  },
  settings: [
    rootSetting,
    {
      key: "maxEntries", label: "Maximum entries", type: "number", defaultValue: 400,
      min: 1, max: 5000, step: 1, description: "Maximum number of entries returned.",
    },
    {
      key: "includeDirectories", label: "Include directories", type: "boolean", defaultValue: true,
      description: "Include directory entries in the listing.",
    },
  ],
  service: "files",
} satisfies ToolDefinition;
