import type { ToolDefinition, ToolSettingField } from "./types.js";

const rootSetting: ToolSettingField = {
  key: "root", label: "Root directory", type: "string", defaultValue: "",
  placeholder: "Repository root",
  description: "Optional repository-relative directory used as the base for this tool. Leave empty for the repository root.",
};

export const fileCreateTool = {
  kind: "file.create",
  name: "create_file",
  group: "files",
  icon: "filePlus",
  label: "Create file",
  hint: "Creates a new text file in the workspace; fails if it already exists.",
  description:
    "Create a new text file in the job workspace with the given content. Paths are relative to the "
    + "configured root directory. Parent directories are created when enabled. Fails if the file already "
    + "exists — use write_file to overwrite. Returns { path, bytes, created }.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "New file path relative to the configured root." },
      content: { type: "string", description: "Full text content for the new file (may be empty)." },
    },
    required: ["path", "content"],
  },
  settings: [
    rootSetting,
    {
      key: "maxBytes", label: "Maximum file bytes", type: "number", defaultValue: 1_000_000,
      min: 1, max: 10_000_000, step: 1, description: "Maximum UTF-8 size of a file this tool may create.",
    },
    {
      key: "createParents", label: "Create parent directories", type: "boolean", defaultValue: true,
      description: "Create missing parent directories automatically.",
    },
  ],
  service: "files",
} satisfies ToolDefinition;
