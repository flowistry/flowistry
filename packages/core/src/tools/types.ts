import type { IconName } from "../nodes/types.js";

/** Groups the tool picker shows, in order. Definitions reference one by id. */
export type ToolGroupId = "tickets" | "board" | "files" | "repositories" | "datetime" | "execution";

/** One configurable value on a tool, editable in the Tools node's tool settings popup. */
export interface ToolSettingField {
  readonly key: string;
  readonly label: string;
  readonly type: "string" | "number" | "boolean";
  readonly defaultValue: string | number | boolean;
  readonly description?: string;
  readonly placeholder?: string;
  /** When present, the field is rendered as a choice from these options. */
  readonly options?: readonly { readonly value: string; readonly label: string }[] | undefined;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly maxLength?: number;
}

export type ToolSettingValue = string | number | boolean;
/** Configured values for one tool, keyed by setting key. */
export type ToolSettingsValues = Record<string, ToolSettingValue>;
/** Per-tool settings saved on a Tools node, keyed by tool kind. */
export type ToolSettings = Record<string, ToolSettingsValues>;

/** One heading of the tool picker. */
export interface ToolGroup {
  readonly id: ToolGroupId;
  readonly label: string;
  readonly icon: IconName;
}

/** One argument the model must supply, described as a small JSON-schema fragment. */
export interface ToolParameter {
  readonly type: "string" | "number" | "boolean" | "array" | "object";
  readonly description?: string;
  readonly enum?: readonly string[];
  readonly items?: ToolParameter;
  readonly required?: readonly string[];
  readonly properties?: Readonly<Record<string, ToolParameter>>;
}

/**
 * A capability an Agent may call. Definitions live in `tools/`, one file each, and are listed in
 * `tools/index.ts` — the same shape as node definitions, for the same reason: the catalog, the
 * schema the model sees and the runtime handler are all derived from one declaration.
 */
export interface ToolDefinition {
  /** Stable id saved in graphs. Never rename one; migrate saved graphs instead. */
  readonly kind: string;
  /** The function name the model calls. Stable too, and unique across the catalog. */
  readonly name: string;
  readonly label: string;
  readonly group: ToolGroupId;
  /** Icon key understood by the web app; mapped to a component there. */
  readonly icon: IconName;
  /** One line for the picker and the node popup. */
  readonly hint: string;
  /** What the model is told this tool does — write it for the model, not for the user. */
  readonly description: string;
  readonly parameters: ToolParameter;
  /** The service the runtime injects into the handler. */
  readonly service: ToolService;
  /** Optional per-tool settings editable in the Tools node; defaults come from each field. */
  readonly settings?: readonly ToolSettingField[];
}

/** Injected capabilities a tool handler may ask for. */
export type ToolService = "ticketDetail" | "ticketEdit" | "board" | "files" | "repository" | "datetime" | "command";

/** The tool-call shape OpenAI-compatible providers expect in a request. */
export interface OpenAiTool {
  readonly type: "function";
  readonly function: {
    readonly name: string;
    readonly description: string;
    readonly parameters: ToolParameter;
  };
}

/** Tool wire entry emitted by a Tools node; the Agent strips the metadata before calling the LLM. */
export interface ConfiguredOpenAiTool extends OpenAiTool {
  readonly "x-flowistry"?: {
    readonly kind: string;
    readonly settings: ToolSettingsValues;
  };
}
