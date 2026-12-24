import type { ToolDefinition, ToolSettingField } from "./types.js";

const rootSetting: ToolSettingField = {
  key: "root", label: "Root directory", type: "string", defaultValue: "",
  placeholder: "Repository root",
  description: "Optional repository-relative directory used as the base for this tool. Leave empty for the repository root.",
};

export const fileDeleteTool = {
  kind: "file.delete",
  name: "delete_file",
  group: "files",
  icon: "trash",
  label: "Delete file",
  hint: "Deletes a file from the workspace (directories only when enabled).",
  description:
    "Delete a file from the job workspace. Paths are relative to the configured root directory. Directories "
    + "are only accepted when recursive deletion is enabled in the tool settings. Returns { path, type }.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "File path relative to the configured root." },
    },
    required: ["path"],
  },
  settings: [
    rootSetting,
    {
      key: "allowDirectories", label: "Allow recursive directory deletion", type: "boolean", defaultValue: false,
      description: "When enabled, delete_file may recursively remove a directory inside the configured root.",
    },
  ],
  service: "files",
} satisfies ToolDefinition;
