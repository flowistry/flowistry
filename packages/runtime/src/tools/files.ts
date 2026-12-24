import {
  fileCreateTool, fileDeleteTool, fileEditTool, fileListTool, fileReadTool, fileWriteTool, grepTool,
  resolveToolSettings, type ToolSettingsValues,
} from "@flowistry/core";
import { missingFiles } from "../nodes/types.js";
import {
  optionalBoolean, optionalNumber, optionalString, settingBoolean, settingNumber, settingString,
  stringArg, textArg, toolRoot, type ToolContext,
} from "./types.js";

function rootOf(agentRoot: string | undefined, config: ToolSettingsValues | undefined): string | undefined {
  return toolRoot(agentRoot, settingString(config, "root"));
}

export async function fileList({ arguments: args, data, config, root: agentRoot }: ToolContext) {
  const cfg = resolveToolSettings(fileListTool, config);
  const path = optionalString(args, "path");
  const recursive = optionalBoolean(args, "recursive") ?? false;
  const root = rootOf(agentRoot, cfg);
  return (data.files ?? missingFiles).list({
    ...(path !== undefined ? { path } : {}),
    ...(root !== undefined ? { root } : {}),
    recursive,
    includeDirectories: settingBoolean(cfg, "includeDirectories", true),
    maxEntries: settingNumber(cfg, "maxEntries", 400),
  });
}

export async function fileRead({ arguments: args, data, config, root: agentRoot }: ToolContext) {
  const cfg = resolveToolSettings(fileReadTool, config);
  const path = stringArg(args, "path", "read_file");
  const startLine = optionalNumber(args, "startLine");
  const endLine = optionalNumber(args, "endLine");
  const root = rootOf(agentRoot, cfg);
  return (data.files ?? missingFiles).read({
    path,
    ...(root !== undefined ? { root } : {}),
    ...(startLine !== undefined ? { startLine } : {}),
    ...(endLine !== undefined ? { endLine } : {}),
    maxBytes: settingNumber(cfg, "maxBytes", 524288),
    lineNumbers: settingBoolean(cfg, "lineNumbers", false),
  });
}

export async function fileCreate({ arguments: args, data, config, root: agentRoot }: ToolContext) {
  const cfg = resolveToolSettings(fileCreateTool, config);
  const path = stringArg(args, "path", "create_file");
  const content = textArg(args, "content", "create_file");
  const root = rootOf(agentRoot, cfg);
  return (data.files ?? missingFiles).create({
    path,
    content,
    ...(root !== undefined ? { root } : {}),
    maxBytes: settingNumber(cfg, "maxBytes", 1_000_000),
    createParents: settingBoolean(cfg, "createParents", true),
  });
}

export async function fileWrite({ arguments: args, data, config, root: agentRoot }: ToolContext) {
  const cfg = resolveToolSettings(fileWriteTool, config);
  const path = stringArg(args, "path", "write_file");
  const content = textArg(args, "content", "write_file");
  const root = rootOf(agentRoot, cfg);
  return (data.files ?? missingFiles).write({
    path,
    content,
    ...(root !== undefined ? { root } : {}),
    maxBytes: settingNumber(cfg, "maxBytes", 1_000_000),
    createParents: settingBoolean(cfg, "createParents", true),
  });
}

export async function fileEdit({ arguments: args, data, config, root: agentRoot }: ToolContext) {
  const cfg = resolveToolSettings(fileEditTool, config);
  const path = stringArg(args, "path", "edit_file");
  const oldText = textArg(args, "oldText", "edit_file");
  const newText = textArg(args, "newText", "edit_file");
  if (oldText === "") throw new Error("edit_file: “oldText” must not be empty.");
  const replaceAll = optionalBoolean(args, "replaceAll") ?? settingBoolean(cfg, "replaceAll", false);
  const root = rootOf(agentRoot, cfg);
  return (data.files ?? missingFiles).edit({
    path,
    oldText,
    newText,
    ...(root !== undefined ? { root } : {}),
    maxBytes: settingNumber(cfg, "maxBytes", 1_000_000),
    replaceAll,
  });
}

export async function fileDelete({ arguments: args, data, config, root: agentRoot }: ToolContext) {
  const cfg = resolveToolSettings(fileDeleteTool, config);
  const path = stringArg(args, "path", "delete_file");
  const root = rootOf(agentRoot, cfg);
  return (data.files ?? missingFiles).delete({
    path,
    ...(root !== undefined ? { root } : {}),
    allowDirectories: settingBoolean(cfg, "allowDirectories", false),
  });
}

export async function grepSearch({ arguments: args, data, config, root: agentRoot }: ToolContext) {
  const cfg = resolveToolSettings(grepTool, config);
  const pattern = stringArg(args, "pattern", "grep");
  if (pattern.trim() === "") throw new Error("grep: “pattern” must not be empty.");
  const path = optionalString(args, "path");
  const globArg = optionalString(args, "glob");
  const globConfig = settingString(cfg, "glob").trim();
  const glob = globArg ?? (globConfig === "" ? undefined : globConfig);
  const caseSensitive = optionalBoolean(args, "caseSensitive") ?? settingBoolean(cfg, "caseSensitive", false);
  const fixedStrings = optionalBoolean(args, "fixedStrings") ?? settingBoolean(cfg, "fixedStrings", false);
  const maxResultsRaw = optionalNumber(args, "maxResults") ?? settingNumber(cfg, "maxResults", 100);
  const maxResults = Math.max(1, Math.min(1000, Math.round(maxResultsRaw)));
  const root = rootOf(agentRoot, cfg);
  return (data.files ?? missingFiles).grep({
    pattern,
    ...(path !== undefined ? { path } : {}),
    ...(glob !== undefined ? { glob } : {}),
    ...(root !== undefined ? { root } : {}),
    caseSensitive,
    fixedStrings,
    respectGitignore: settingBoolean(cfg, "respectGitignore", true),
    maxResults,
  });
}
