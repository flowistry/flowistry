import { z } from "zod";
import { boardListTool } from "./board-list.js";
import { datetimeAddTool } from "./datetime-add.js";
import { datetimeDiffTool } from "./datetime-diff.js";
import { datetimeFormatTool } from "./datetime-format.js";
import { datetimeNowTool } from "./datetime-now.js";
import { datetimeParseTool } from "./datetime-parse.js";
import { fileCreateTool } from "./file-create.js";
import { fileDeleteTool } from "./file-delete.js";
import { fileEditTool } from "./file-edit.js";
import { fileListTool } from "./file-list.js";
import { fileReadTool } from "./file-read.js";
import { fileWriteTool } from "./file-write.js";
import { grepTool } from "./grep.js";
import type { ToolSettingField } from "./types.js";
import { repositoryListFilesTool } from "./repository-list-files.js";
import { repositoryReadFileTool } from "./repository-read-file.js";
import { repositorySearchTool } from "./repository-search.js";
import { ticketAddCommentTool, ticketGetCommentsTool } from "./ticket-comments.js";
import { ticketGetTool } from "./ticket-get.js";
import { ticketUpdateTool } from "./ticket-update.js";
import { handoffNodes } from "../nodes/handoff.js";
import type { IconName } from "../nodes/types.js";
import { runCommandTool } from "./run-command.js";
import type {
  ConfiguredOpenAiTool, OpenAiTool, ToolDefinition, ToolGroup, ToolSettings, ToolSettingsValues,
} from "./types.js";

/** Handoff tools inherit the node catalog shape; their picker icons are chosen per tool. */
const handoffToolIcons: Record<(typeof handoffNodes)[number]["kind"], IconName> = {
  "ticket.link_run": "link",
  "fields.definitions": "book",
  "fields.options": "list",
  "fields.get": "braces",
  "fields.set": "edit",
  "fields.clear": "eraser",
  "artifact.publish": "upload",
  "artifact.list": "package",
  "artifact.get": "eye",
  "artifact.download": "download",
  "pipeline.execute": "run",
};

/**
 * Every tool an Agent can be given, in menu order. One file per tool and this list is the only
 * thing new code has to add; `ToolKind` and the saved-graph schema derive from it.
 */
const handoffTools = handoffNodes.filter(node => node.kind !== "pipeline.execute").map(node => ({
  kind: node.kind, name: node.label.toLowerCase().replaceAll(" ", "_"), label: node.label,
  group: "tickets" as const,
  icon: handoffToolIcons[node.kind],
  hint: node.hint, description: node.kind === "fields.definitions"
    ? "List active project custom fields with their keys, types, groups and allowed option values. Use this before changing an enum or multi field: its values are the literal option strings, not separate IDs. fieldKey optionally filters to comma-separated keys. Returns fields as JSON and an options object mapping each key to its allowed strings."
    : node.kind === "fields.options"
      ? "Get the allowed values for one enum, multi or boolean project custom field. Pass fieldKey. Returns options as a JSON array, text as a comma-separated list, field metadata, and count. Enum values are literal option strings, not separate IDs."
      : `${node.hint} All arguments are strings. Use JSON text for objects and arrays. Mode: wait or queue.`,
  service: "ticketEdit" as const,
  parameters: {
    type: "object" as const, required: node.requiredInputs,
    properties: Object.fromEntries(node.inputs.map(key => [key, { type: "string" as const }])),
  },
}));

export const toolDefinitions = [
  ...handoffTools,
  ticketGetTool,
  ticketUpdateTool,
  ticketGetCommentsTool,
  ticketAddCommentTool,
  boardListTool,
  fileListTool,
  fileReadTool,
  fileCreateTool,
  fileWriteTool,
  fileEditTool,
  fileDeleteTool,
  grepTool,
  repositoryListFilesTool,
  repositoryReadFileTool,
  repositorySearchTool,
  datetimeNowTool,
  datetimeParseTool,
  datetimeFormatTool,
  datetimeAddTool,
  datetimeDiffTool,
  runCommandTool,
] as const satisfies readonly ToolDefinition[];

export type ToolKind = typeof toolDefinitions[number]["kind"];

/** Picker headings, in the order the menu shows them. */
export const toolGroups: readonly ToolGroup[] = [
  { id: "tickets", label: "Tickets", icon: "ticket" },
  { id: "board", label: "Board", icon: "boards" },
  { id: "files", label: "File I/O", icon: "folder" },
  { id: "repositories", label: "Repositories", icon: "repo" },
  { id: "datetime", label: "Date & time", icon: "calendarClock" },
  { id: "execution", label: "Execution", icon: "run" },
];

const toolSettingValueSchema = z.union([z.string().max(8000), z.number(), z.boolean()]);
export const toolSettingsSchema = z.record(
  z.string().max(80),
  z.record(z.string().max(80), toolSettingValueSchema),
) as unknown as z.ZodType<ToolSettings>;

/** Fill in a tool's defaults and clamp/validate configured values before use. */
export function resolveToolSettings(
  definition: { readonly settings?: readonly ToolSettingField[] | undefined },
  raw?: Record<string, unknown> | ToolSettingsValues | undefined,
): ToolSettingsValues {
  const values: ToolSettingsValues = {};
  for (const field of definition.settings ?? []) {
    const value = raw?.[field.key];
    if (field.type === "boolean") {
      values[field.key] = typeof value === "boolean"
        ? value
        : typeof value === "string" ? value === "true" : Boolean(field.defaultValue);
      continue;
    }
    if (field.type === "number") {
      const parsed = typeof value === "number"
        ? value
        : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
      const fallback = typeof field.defaultValue === "number" ? field.defaultValue : 0;
      let numberValue = Number.isFinite(parsed) ? parsed : fallback;
      if (field.min !== undefined) numberValue = Math.max(field.min, numberValue);
      if (field.max !== undefined) numberValue = Math.min(field.max, numberValue);
      values[field.key] = field.step !== undefined && field.step >= 1 ? Math.round(numberValue) : numberValue;
      continue;
    }
    const text = typeof value === "string" ? value : String(field.defaultValue ?? "");
    values[field.key] = text.slice(0, field.maxLength ?? 8000);
  }
  return values;
}

/** Non-empty tuple, which is what `z.enum` wants. */
export const toolKinds = toolDefinitions.map(definition => definition.kind) as unknown as
  readonly [ToolKind, ...ToolKind[]];

export const toolCatalog = Object.fromEntries(
  toolDefinitions.map(definition => [definition.kind, definition]),
) as Record<ToolKind, ToolDefinition>;

export const toolKindSchema = z.enum(toolKinds);

/** True for a known tool id, so callers can index the catalog after checking. */
export function isToolKind(kind: string): kind is ToolKind {
  return kind in toolCatalog;
}

/** The tools a node selected, in catalog order, ignoring unknown ids left by older builds. */
export function selectedTools(kinds: readonly string[] | undefined): ToolDefinition[] {
  return toolDefinitions.filter(definition => kinds?.includes(definition.kind) === true);
}

/** A tool as the provider expects it, with the function name the model calls. */
export function openAiTool(definition: ToolDefinition): OpenAiTool {
  return {
    type: "function",
    function: {
      name: definition.name,
      description: definition.description,
      parameters: definition.parameters,
    },
  };
}

/**
 * The `tools` array sent with an agent's chat request. Configurable tools carry their resolved
 * settings in an `x-flowistry` metadata block that the Agent strips before calling the provider.
 */
export function openAiTools(kinds: readonly string[] | undefined, settings?: ToolSettings | undefined): ConfiguredOpenAiTool[] {
  return selectedTools(kinds).map((definition): ConfiguredOpenAiTool => {
    const base = openAiTool(definition);
    if ((definition.settings?.length ?? 0) === 0) return base;
    return {
      ...base,
      "x-flowistry": {
        kind: definition.kind,
        settings: resolveToolSettings(definition, settings?.[definition.kind]),
      },
    };
  });
}

/** The tool a model named in a call, or undefined when this build has no such tool. */
export function toolByFunctionName(name: string): ToolDefinition | undefined {
  return toolDefinitions.find(definition => definition.name === name);
}

export * from "./types.js";
export * from "./ticket-comments.js";
export * from "./ticket-get.js";
export * from "./ticket-update.js";
export * from "./board-list.js";
export * from "./file-list.js";
export * from "./file-read.js";
export * from "./file-create.js";
export * from "./file-write.js";
export * from "./file-edit.js";
export * from "./file-delete.js";
export * from "./grep.js";
export * from "./repository-list-files.js";
export * from "./repository-read-file.js";
export * from "./repository-search.js";
export * from "./datetime-now.js";
export * from "./datetime-parse.js";
export * from "./datetime-format.js";
export * from "./datetime-add.js";
export * from "./datetime-diff.js";
export * from "./run-command.js";
