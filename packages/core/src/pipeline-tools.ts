import { z } from "zod";
import type { IconName } from "./nodes/types.js";
import type { ToolSettingField } from "./tools/types.js";

/** A value kind the manual Pipeline input node can ask a caller for. */
export type PipelineToolInputType = "text" | "markdown" | "number" | "boolean" | "date" | "image";

export const PIPELINE_TOOL_DESCRIPTION_LIMIT = 1000;
export const PIPELINE_TOOL_PRESETS_LIMIT = 8;
export const PIPELINE_TOOL_NAME_RE = /^[a-z][a-z0-9_]{2,63}$/;
export const PIPELINE_TOOL_DEFAULT_MODE = "wait";
export const PIPELINE_TOOL_DEFAULT_TIMEOUT_SECONDS = 900;
export const PIPELINE_TOOL_MAX_TIMEOUT_SECONDS = 7200;

/** Icons a pipeline tool preset can show in Agent tool lists and the picker. */
export const PIPELINE_TOOL_ICON_CHOICES = [
  "workflow", "sparkles", "run", "bot", "wrench", "zap", "ticket", "boards",
  "book", "braces", "list", "edit", "search", "globe", "package", "upload",
  "link", "clipboardCheck", "flag", "filter", "repo", "terminal", "eye", "download",
] as const satisfies readonly IconName[];
export type PipelineToolIcon = (typeof PIPELINE_TOOL_ICON_CHOICES)[number];
export const PIPELINE_TOOL_DEFAULT_ICON: PipelineToolIcon = "workflow";

/** Keeps stored presets safe when an older row has no icon or an unknown one. */
export function pipelineToolIcon(value: string | null | undefined): PipelineToolIcon {
  return (PIPELINE_TOOL_ICON_CHOICES as readonly string[]).includes(value ?? "")
    ? value as PipelineToolIcon
    : PIPELINE_TOOL_DEFAULT_ICON;
}

export const pipelineToolPresetSchema = z.object({
  id: z.uuid(),
  icon: z.enum(PIPELINE_TOOL_ICON_CHOICES).default(PIPELINE_TOOL_DEFAULT_ICON),
  name: z.string().trim().regex(PIPELINE_TOOL_NAME_RE,
    "Use 3–64 lowercase letters, digits or underscores, starting with a letter."),
  description: z.string().trim().max(PIPELINE_TOOL_DESCRIPTION_LIMIT),
  inputNodeId: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
});
export type PipelineToolPreset = z.infer<typeof pipelineToolPresetSchema>;

/** Per-Agent settings for every pipeline tool: execution mode and wait timeout. */
export const PIPELINE_TOOL_SETTINGS: readonly ToolSettingField[] = [
  {
    key: "mode",
    label: "Mode",
    type: "string",
    defaultValue: PIPELINE_TOOL_DEFAULT_MODE,
    options: [
      { value: "wait", label: "Wait for completion" },
      { value: "queue", label: "Queue and continue" },
    ],
    description: "Wait returns the pipeline output to the Agent. Queue starts the run, returns its run id, and lets the Agent continue.",
  },
  {
    key: "timeoutSeconds",
    label: "Timeout (seconds)",
    type: "number",
    defaultValue: PIPELINE_TOOL_DEFAULT_TIMEOUT_SECONDS,
    min: 1,
    max: PIPELINE_TOOL_MAX_TIMEOUT_SECONDS,
    step: 1,
    description: "Maximum time to wait for the run when Mode is Wait.",
  },
];

export interface PipelineToolInputField {
  readonly name: string;
  readonly type: PipelineToolInputType;
  readonly default?: string | undefined;
  readonly required?: boolean | undefined;
}

export interface PipelineToolDefinition {
  readonly id: string;
  /** Stable tool key, `pipeline:<preset id>`, used by Agent tool settings. */
  readonly key: string;
  /** Function name sent to the model. */
  readonly name: string;
  /** Human-facing label in the Agent tool picker. */
  readonly label: string;
  readonly description: string;
  readonly icon: IconName;
  readonly pipelineId: string;
  readonly pipelineName: string;
  readonly inputNodeId: string;
  readonly inputNodeLabel: string;
  readonly inputFields: readonly PipelineToolInputField[];
  readonly parameters: {
    readonly type: "object";
    readonly properties: Readonly<Record<string, {
      readonly type: "string" | "number" | "boolean";
      readonly description?: string;
    }>>;
    readonly required?: readonly string[];
  };
  readonly settings: readonly ToolSettingField[];
}

export function pipelineToolKey(id: string): string {
  return `pipeline:${id}`;
}

export function pipelineToolInputFields(fields: readonly {
  name: string; type: PipelineToolInputType; default?: string | undefined; required?: boolean | undefined;
}[]): readonly PipelineToolInputField[] {
  const source = fields.length > 0 ? fields : [{ name: "text", type: "text" as const, required: true }];
  return source.map(field => ({
    name: field.name,
    type: field.type,
    ...(field.default !== undefined && field.default !== "" ? { default: field.default } : {}),
    ...(field.required === true ? { required: true } : {}),
  }));
}

export function pipelineToolParameters(fields: readonly {
  name: string; type: PipelineToolInputType; default?: string | undefined; required?: boolean | undefined;
}[]): PipelineToolDefinition["parameters"] {
  const input = pipelineToolInputFields(fields);
  const properties: Record<string, { type: "string" | "number" | "boolean"; description?: string }> = {};
  const required: string[] = [];
  for (const field of input) {
    const type = field.type === "number" ? "number" : field.type === "boolean" ? "boolean" : "string";
    const detail = field.type === "image"
      ? "Image URL."
      : field.type === "date" ? "Date in YYYY-MM-DD format."
        : field.type === "markdown" ? "Markdown text." : `${field.type} value.`;
    properties[field.name] = {
      type,
      description: field.default !== undefined ? `${detail} Defaults to ${field.default}.` : detail,
    };
    if (field.required === true) required.push(field.name);
  }
  return {
    type: "object",
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}
