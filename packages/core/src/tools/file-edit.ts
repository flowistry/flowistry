import type { ToolDefinition, ToolSettingField } from "./types.js";

const rootSetting: ToolSettingField = {
  key: "root", label: "Root directory", type: "string", defaultValue: "",
  placeholder: "Repository root",
  description: "Optional repository-relative directory used as the base for this tool. Leave empty for the repository root.",
};

export const fileEditTool = {
  kind: "file.edit",
  name: "edit_file",
  group: "files",
  icon: "filePen",
  label: "Edit file",
  hint: "Replaces exact text in an existing workspace file.",
  description:
    "Edit an existing text file in the job workspace by replacing exact text. Paths are relative to the "
    + "configured root directory. oldText must be non-empty and match the file; if it occurs more than once, "
    + "include surrounding context or set replaceAll=true. Returns { path, replacements, bytes }.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "File path relative to the configured root." },
      oldText: { type: "string", description: "Exact text to find in the file." },
      newText: { type: "string", description: "Replacement text (may be empty to delete the matched text)." },
      replaceAll: { type: "boolean", description: "Replace every occurrence instead of exactly one." },
    },
    required: ["path", "oldText", "newText"],
  },
  settings: [
    rootSetting,
    {
      key: "maxBytes", label: "Maximum file bytes", type: "number", defaultValue: 1_000_000,
      min: 1, max: 10_000_000, step: 1, description: "Maximum UTF-8 size allowed before and after editing.",
    },
    {
      key: "replaceAll", label: "Replace all matches by default", type: "boolean", defaultValue: false,
      description: "Replace every occurrence when the model does not pass replaceAll explicitly.",
    },
  ],
  service: "files",
} satisfies ToolDefinition;
