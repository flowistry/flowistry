import type { ToolDefinition, ToolSettingField } from "./types.js";

const rootSetting: ToolSettingField = {
  key: "root", label: "Root directory", type: "string", defaultValue: "",
  placeholder: "Repository root",
  description: "Optional repository-relative directory used as the base for this tool. Leave empty for the repository root.",
};

export const fileReadTool = {
  kind: "file.read",
  name: "read_file",
  group: "files",
  icon: "eye",
  label: "Read file",
  hint: "Reads a text file from the workspace with optional line range.",
  description:
    "Read a text file from the job workspace. Paths are relative to the configured root directory. "
    + "Use startLine and endLine (1-based, inclusive) to read a slice of a large file. Returns "
    + "{ path, content, startLine, endLine, totalLines, bytes, truncated }. Binary and oversized files are rejected.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "File path relative to the configured root." },
      startLine: { type: "number", description: "Optional 1-based first line to return." },
      endLine: { type: "number", description: "Optional 1-based last line to return (inclusive)." },
    },
    required: ["path"],
  },
  settings: [
    rootSetting,
    {
      key: "maxBytes", label: "Maximum output bytes", type: "number", defaultValue: 524288,
      min: 1024, max: 4_000_000, step: 1, description: "Maximum content bytes returned by one read.",
    },
    {
      key: "lineNumbers", label: "Prefix lines with line numbers", type: "boolean", defaultValue: false,
      description: "When enabled, each returned line is prefixed with its 1-based line number.",
    },
  ],
  service: "files",
} satisfies ToolDefinition;
