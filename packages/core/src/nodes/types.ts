import { z } from "zod";
import type { JsonField, PortType, TriggerFieldType } from "./fields.js";
import type { MemoryRequirement } from "../memory.js";
import type { ApprovalMode, ReviewItemConfig } from "../approvals.js";
import type { ReasoningEffort } from "../settings.js";
import type { SwitchCase } from "./switch.js";

/** Field names a graph node may configure beyond the shared `id`/`kind`/`label`/position. @internal */
export const keySchema = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);

/** Icon keys understood by the web app. Definitions name an icon; the page maps it to a component. */
export const iconNames = [
  "run", "plus", "rename", "boards", "trash", "edit", "eye", "clipboardCheck",
  "caseUpper", "caseLower", "scissors", "combine", "split", "route", "merge", "sparkles",
  "flag", "filter", "zap", "ticket", "braces", "wrench", "bot", "list", "book", "package", "error", "globe",
  "link", "upload", "download", "comment", "commentAdd", "folder", "folderTree",
  "filePlus", "filePen", "fileCode", "save", "search", "repo",
  "calendarClock", "calendarSearch", "calendarDays", "calendarPlus", "hourglass",
  "terminal", "eraser", "workflow",
] as const;
export type IconName = typeof iconNames[number];

/** Canvas accent keys; `components/PipelineCanvas` maps them to concrete colors. */
export const nodeAccents = ["emerald", "violet", "cyan", "indigo", "fuchsia", "amber", "rose"] as const;
export type NodeAccent = typeof nodeAccents[number];

export type NodeGroupId = "reviews" | "triggers" | "tickets" | "board" | "flow" | "text" | "data" | "git" | "execution" | "docker" | "logging" | "intelligence" | "outputs";

/** A third menu level for a group with enough nodes to warrant subcategories. */
export interface NodeSubgroup {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
}

/** One entry of the node menu. Definitions reference it by id, so adding a group is one row. */
export interface NodeGroup {
  readonly id: NodeGroupId;
  readonly label: string;
  readonly icon: IconName;
  readonly subgroups?: readonly NodeSubgroup[];
}

export const nodeGroups: readonly NodeGroup[] = [
  { id: "triggers", label: "Triggers", icon: "zap" },
  { id: "tickets", label: "Tickets", icon: "ticket", subgroups: [
    { id: "general", label: "General", icon: "edit" },
    { id: "actions", label: "Actions", icon: "zap" },
    { id: "comments", label: "Comments", icon: "book" },
    { id: "fields", label: "Fields", icon: "braces" },
    { id: "artifacts", label: "Artifacts", icon: "package" },
  ] },
  { id: "board", label: "Board", icon: "boards" },
  { id: "flow", label: "Flow control", icon: "split" },
  { id: "text", label: "Text", icon: "caseUpper" },
  { id: "data", label: "Data", icon: "braces" },
  { id: "reviews", label: "Code reviews", icon: "clipboardCheck" },
  { id: "git", label: "Git", icon: "merge" },
  { id: "execution", label: "Execution", icon: "run" },
  { id: "docker", label: "Docker", icon: "package" },
  { id: "logging", label: "Logging", icon: "list" },
  { id: "intelligence", label: "Intelligence", icon: "sparkles" },
  { id: "outputs", label: "Outputs", icon: "flag" },
];

/** Text fields a node popup can switch to a `{{ … }}` template; see `dynamic.ts`. */
export const dynamicFieldKeys = ["prompt", "systemPrompt", "compareText", "command", "message"] as const;
export type DynamicFieldKey = typeof dynamicFieldKeys[number];

/** Which graph-node field a template lives in, and what its editor calls it. */
export interface DynamicFieldSpec {
  readonly key: DynamicFieldKey;
  readonly label: string;
  readonly multiline?: boolean;
}

/** Nodes that start runs; their ports come from the run payload rather than wires. */
export type NodeRole = "manual" | "ticketSource";

/** Nodes whose handler talks to project data; the runtime injects the reader/writer. */
export type NodeService = "board" | "ticketEdit" | "ticketDetail" | "ticketComments" | "ticketComment";

/** How an ordinary node decides it has nothing to do. Sources are skipped by run matching instead. */
export type NodeSkip = "anyInput" | "noInput";

/** Everything that is true of a node kind, in the file that introduces it. */
export interface NodeDefinition {
  /** Stable graph key. Never rename one; migrate saved graphs instead. */
  readonly kind: string;
  readonly label: string;
  readonly group: NodeGroupId;
  /** Optional subgroup id within a group that declares `subgroups`. */
  readonly subgroup?: string;
  readonly icon: IconName;
  readonly accent: NodeAccent;
  /** One sentence shown on the card and in the picker. */
  readonly hint: string;
  /** Every port you can wire. `requiredInputs` are the ones a saved flow must wire. */
  readonly inputs: readonly string[];
  readonly requiredInputs?: readonly string[];
  readonly outputs: readonly string[];
  /** Mutually exclusive flow connectors. The handler emits only the chosen connector's key. */
  readonly flowBranches?: readonly string[];
  /** Extra graph-node fields this kind understands; shapes merge into the graph schema. */
  readonly config?: z.ZodRawShape;
  /** Text fields the node popup offers in template mode. */
  readonly dynamicFields?: readonly DynamicFieldSpec[];
  /** Sources start runs instead of receiving them. */
  readonly role?: NodeRole;
  /** Marks a node that needs a service injected by the worker. */
  readonly service?: NodeService;
  /** The wildcard ticket trigger, which honours event/type/column filters. */
  readonly wildcard?: boolean;
  /** The manual input, which the Run dialog drives directly. */
  readonly entry?: boolean;
  /** A run is only complete when it reaches one of these (the Output node). */
  readonly terminal?: boolean;
  /** Input ports that depend on configuration (If / else's optional `input2`). */
  readonly extraInputs?: (node: NodeView) => readonly string[];
  /** Input ports configuration makes mandatory (each field of a Combine fields node). */
  readonly requiredFor?: (node: NodeView) => readonly string[];
  /** Output ports that depend on configuration (manual fields, board selection). */
  readonly outputsFor?: (node: NodeView) => readonly string[];
  /** Type of a port when it is not plain text. */
  readonly portType?: (node: NodeView, port: string) => PortType | undefined;
  /** Default skip policy; omitted means skip when any wired input is missing. */
  readonly skip?: NodeSkip;
  /** A pure flow delay: downstream steps see the same previous output this node received. */
  readonly passthrough?: boolean;
}

/**
 * The subset of a graph node definitions may read. Declared here instead of importing `GraphNode`
 * so a definition does not depend on the schema that assembles the definitions.
 */
export interface NodeView {
  readonly inputValues?: Readonly<Record<string, unknown>> | undefined;
  readonly approvalMode?: ApprovalMode | undefined;
  readonly reviewItems?: readonly ReviewItemConfig[] | undefined;
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly fields?: readonly { id: string; name: string; type: TriggerFieldType; default?: string | undefined; required?: boolean | undefined }[] | undefined;
  readonly jsonFields?: readonly JsonField[] | undefined;
  readonly boardEntryId?: string | undefined;
  readonly boardId?: string | undefined;
  readonly condition?: string | undefined;
  readonly compareType?: string | undefined;
  readonly switchCases?: readonly SwitchCase[] | undefined;
  readonly compareText?: unknown;
  readonly command?: unknown;
  readonly cwd?: string | undefined;
  readonly maxOutputBytes?: number | undefined;
  readonly failOnNonZero?: boolean | undefined;
  readonly requiresDind?: boolean | undefined;
  readonly noCache?: boolean | undefined;
  readonly pull?: boolean | undefined;
  readonly network?: "default" | "none" | "host" | undefined;
  readonly workspaceAccess?: "rw" | "ro" | "none" | undefined;
  readonly repositoryMode?: "list" | "text" | "expression" | undefined;
  readonly repository?: string | undefined;
  readonly branch?: string | undefined;
  readonly diffMode?: "working" | "staged" | "unstaged" | "base" | undefined;
  readonly message?: unknown;
  readonly prompt?: unknown;
  readonly systemPrompt?: unknown;
  readonly model?: string | undefined;
  readonly temperature?: number | undefined;
  readonly reasoningEffort?: ReasoningEffort | undefined;
  readonly timeoutSeconds?: number | undefined;
  readonly events?: readonly string[] | undefined;
  readonly typeIds?: readonly string[] | undefined;
  readonly statusIds?: readonly string[] | undefined;
  /** Tool ids an Agent or a Tools node carries; each is a catalog entry. */
  readonly tools?: readonly string[] | undefined;
  /** Fields an Array node collects, in order. */
  readonly arrayFields?: readonly JsonField[] | undefined;
  /** Model↔tool turns an Agent may take. */
  readonly maxSteps?: number | undefined;
  /** LLM Call and Agent final output: text or structured fields. */
  readonly outputMode?: "text" | "fields" | undefined;
  /** Extra attempts when structured output fails validation. */
  readonly retries?: number | undefined;
  /** Model nodes: save provider HTTP requests and responses with the run. Defaults to true. */
  readonly logRawHttp?: boolean | undefined;
  /** Safety bound for a While loop node. */
  readonly maxIterations?: number | undefined;
  /** The loop controller whose body this node belongs to, if any. */
  readonly loopId?: string | undefined;
  /** Completion items an Agent must mark done before it may finish. */
  /** Severity used by Log nodes. */
  readonly logLevel?: "debug" | "info" | "warn" | "error" | undefined;
  /** What a Project memory node resolves from the project's memory. */
  readonly memoryRequirements?: readonly MemoryRequirement[] | undefined;
}
