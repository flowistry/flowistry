import { z } from "zod";
import { ticketStatusColors, ticketStatusIcons, type TicketStatusColor, type TicketStatusIcon } from "./appearance.js";
import type { RunArtifactSummary, RunnerMetricSample } from "./runner.js";
import type { TokenUsage } from "./token-usage.js";
import { checkTemplate, dynamicTextSchema, templateNodeRefs, templateVariables, type DynamicText } from "./dynamic.js";
import { type ToolKind, type ToolSettings } from "./tools/index.js";
import type { MemoryRequirement } from "./memory.js";
import {
  definitionOf, isPipelineInputSystemField, llmUsesFields, nodeCatalog, nodeConfigShape, nodeKinds, ticketFields, legacyTicketFields,
  type BranchCompareType, type BranchCondition, type DynamicFieldKey, type DynamicFieldSpec, type HttpMethod,
  type JsonField, type NodeKind, type PortType, type TicketTrigger, type TriggerField,
  isSwitchPort, switchProblem, type SwitchCase,
} from "./nodes/index.js";
import { reviewTriggers, isReviewTrigger, requiresEvent, approvalTriggers, isApprovalTrigger, ticketTriggers } from "./nodes/ticket-source.js";
import type { ApprovalMode, ReviewItemConfig } from "./approvals.js";
import {
  analyzeLoops, FOR_EACH_ITEM_BRANCH, FOR_EACH_ITEMS_BRANCH, FOR_EACH_LEGACY_RESULTS_BRANCH, isLoopKind,
} from "./loops.js";
import { structuredFieldsProblem } from "./structured.js";
import { PIPELINE_TOOL_PRESETS_LIMIT, pipelineToolPresetSchema, type PipelineToolPreset } from "./pipeline-tools.js";
import type { ReasoningEffort } from "./settings.js";

export function isTicketTrigger(kind: string): kind is TicketTrigger {
  return requiresEvent(kind) || ticketTriggers.some(event => event === kind);
}

/** Node kinds that start a run from a ticket change, including the wildcard trigger. */
export const ticketSourceKinds = [...ticketTriggers, ...approvalTriggers, ...reviewTriggers, "ticket.any"] as const;
export type TicketSourceKind = typeof ticketSourceKinds[number];
export function isTicketSource(kind: string): kind is TicketSourceKind {
  return definitionOf(kind)?.role === "ticketSource";
}

/** Node kinds that write back to a ticket rather than start a run. */
export const ticketEditKinds = ["ticket.edit"] as const;
export type TicketEditKind = typeof ticketEditKinds[number];
export function isTicketEdit(kind: string): kind is TicketEditKind {
  return definitionOf(kind)?.service === "ticketEdit";
}

export const ticketDetailKinds = ["ticket.details"] as const;
export type TicketDetailKind = typeof ticketDetailKinds[number];
export function isTicketDetail(kind: string): kind is TicketDetailKind {
  return definitionOf(kind)?.service === "ticketDetail";
}

/**
 * `LISTEN`/`NOTIFY` channel that wakes the pipeline worker when a run is queued.
 * The notifying API and the listening worker both read it here so they cannot drift.
 */
export const RUN_QUEUE_CHANNEL = "flowistry_run_queue";

/** Every field a graph node may carry. Node kinds declare their extra config in `nodes/`. */
export interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  x: number;
  y: number;
  boardEntryId?: string | undefined;
  /** Static board selection for ticket sources and board lookups. */
  boardId?: string | undefined;
  events?: TicketTrigger[] | undefined;
  watchField?: string | undefined;
  watchApproval?: string | undefined;
  approvalMode?: ApprovalMode | undefined;
  reviewItems?: ReviewItemConfig[] | undefined;
  typeIds?: string[] | undefined;
  statusIds?: string[] | undefined;
  condition?: BranchCondition | undefined;
  compareType?: BranchCompareType | undefined;
  switchCases?: SwitchCase[] | undefined;
  compareText?: DynamicText | undefined;
  /** Global LLM provider preset; omitted uses the default. */
  providerId?: string | undefined;
  model?: string | undefined;
  prompt?: DynamicText | undefined;
  systemPrompt?: DynamicText | undefined;
  temperature?: number | undefined;
  reasoningEffort?: ReasoningEffort | undefined;
  timeoutSeconds?: number | undefined;
  fields?: TriggerField[] | undefined;
  jsonFields?: JsonField[] | undefined;
  /** Fields an Array node collects, in order. */
  arrayFields?: JsonField[] | undefined;
  /** Tool ids a Tools node exposes to an Agent. */
  tools?: ToolKind[] | undefined;
  /** Pipeline tool preset ids this Agent may call. */
  pipelineTools?: string[] | undefined;
  /** Per-tool settings saved on a Tools node, keyed by tool kind. */
  toolSettings?: ToolSettings | undefined;
  /** Requirements a Project memory node resolves. */
  memoryRequirements?: MemoryRequirement[] | undefined;
  /** Model↔tool turns an Agent may take. */
  maxSteps?: number | undefined;
  /** Maximum conversation size in messages for an Agent request. */
  maxMessages?: number | undefined;
  /** Workspace-relative root directory for an Agent's command, file, grep and artifact operations. */
  rootDirectory?: string | undefined;
  /** LLM Call and Agent final output: text or structured fields. */
  outputMode?: "text" | "fields" | undefined;
  /** Extra attempts when the final structured output fails validation. */
  retries?: number | undefined;
  /** Model nodes: save provider HTTP requests and responses with this run for the Raw HTTP inspector. Defaults to true. */
  logRawHttp?: boolean | undefined;
  /** Maximum iterations a While loop may run before failing. */
  maxIterations?: number | undefined;
  /** Runs this node inside the named loop controller's body once per iteration. */
  loopId?: string | undefined;
  /** Log nodes: severity written into the run log. */
  logLevel?: "debug" | "info" | "warn" | "error" | undefined;
  /** Run command node: shell command template, working dir, limits and optional DinD requirement. */
  command?: DynamicText | undefined;
  cwd?: string | undefined;
  maxOutputBytes?: number | undefined;
  failOnNonZero?: boolean | undefined;
  requiresDind?: boolean | undefined;
  /** HTTP request node: method, redirects and whether 4xx/5xx responses fail the step. */
  method?: HttpMethod | undefined;
  failOnError?: boolean | undefined;
  followRedirects?: boolean | undefined;
  /** Docker build/run node settings. */
  noCache?: boolean | undefined;
  pull?: boolean | undefined;
  network?: "default" | "none" | "host" | undefined;
  workspaceAccess?: "rw" | "ro" | "none" | undefined;
  /** Git nodes: repository selector, local/upstream branch name and commit message template. */
  repositoryMode?: "list" | "text" | "expression" | undefined;
  repository?: string | undefined;
  branch?: string | undefined;
  message?: DynamicText | undefined;
  /** Git diff node: what to compare the workspace against. */
  diffMode?: "working" | "staged" | "unstaged" | "base" | undefined;
  /** Lock ticket edits and decisions. Defaults on for event triggers, off for explicit links. */
  preventManualChanges?: boolean | undefined;
  actionForm?: import("./actions.js").ActionForm | undefined;
  /** Add Ticket Action: values evaluated by the run and supplied when the button is clicked. */
  actionInputs?: Record<string, import("./actions.js").ActionInputConfig> | undefined;
  /** Per-port input values configured in the node popup as literal text or {{ expressions }}. */
  inputValues?: Record<string, DynamicText> | undefined;
  /** Per-port input editor mode: List (choose from project data), Text, or Expression. */
  inputModes?: Record<string, "list" | "text" | "expression"> | undefined;
}
/** Older pipelines have no saved checkbox value and retain their original locking policy. */
export function nodePreventsManualChanges(node: Pick<GraphNode, "kind" | "preventManualChanges">): boolean {
  return node.preventManualChanges ?? isTicketSource(node.kind);
}

export interface GraphEdge {
  id: string; from: string; to: string;
  /** Named flow branch a connection leaves from; omitted = main out. */
  fromPort?: string | undefined;
  /** Legacy data-wire target port; kept so old snapshots remain readable. */
  toPort?: string | undefined;
}
export interface Graph { version: 1; nodes: GraphNode[]; edges: GraphEdge[] }

// An action default may reference a full 80-character Pipeline input name.
const inputPortKey = z.string().regex(/^(?:param_)?[a-zA-Z0-9_-]{1,80}$/);

/**
 * The schema is assembled from each kind's config shape, so a new kind can add fields without
 * editing this file. `Graph` stays a flat, stable type for the editors and the worker.
 */
export const graphSchema = z.object({
  version: z.literal(1),
  nodes: z.array(z.object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
    kind: z.enum(nodeKinds),
    label: z.string().min(1).max(100), x: z.number(), y: z.number(),
    inputValues: z.record(inputPortKey, dynamicTextSchema).optional(),
    inputModes: z.record(inputPortKey, z.enum(["list", "text", "expression"])).optional(),
    ...nodeConfigShape,
  })).max(100),
  edges: z.array(z.object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
    from: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
    to: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/),
    fromPort: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/).optional(),
    toPort: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/).optional(),
  })).max(300),
}) as unknown as z.ZodType<Graph>;

export function sampleGraph(): Graph {
  return {
    version: 1,
    nodes: [
      { id: "input", kind: "trigger", label: "Pipeline input", x: 10, y: 130 },
      { id: "caps", kind: "stage", label: "Uppercase", x: 300, y: 130 },
      { id: "result", kind: "sink", label: "Output", x: 590, y: 130 },
    ],
    edges: [
      { id: "e1", from: "input", to: "caps" },
      { id: "e2", from: "caps", to: "result" },
    ],
  };
}

/**
 * Folds legacy standalone Tools nodes into their Agent nodes and removes the Tools node and its
 * connections. Agent nodes now own their tool list (`tools` + `toolSettings`); older saved graphs
 * are normalised on read/save/run so the Tools node never appears again.
 */
function stripRetiredAgentTools(graph: Graph): Graph {
  let changed = false;
  const nodes = graph.nodes.map(node => {
    if (node.kind !== "agent" && (node.kind as string) !== "tools") return node;
    const tools = node.tools?.filter(kind => (kind as string) !== "pipeline.execute");
    const settingsEntries = node.toolSettings === undefined
      ? undefined : Object.entries(node.toolSettings).filter(([kind]) => kind !== "pipeline.execute");
    const toolSettings = settingsEntries !== undefined && settingsEntries.length > 0
      ? Object.fromEntries(settingsEntries) : undefined;
    const toolsChanged = tools !== undefined && tools.length !== (node.tools?.length ?? 0);
    const settingsChanged = settingsEntries !== undefined && settingsEntries.length !== Object.keys(node.toolSettings ?? {}).length;
    if (!toolsChanged && !settingsChanged) return node;
    changed = true;
    const next = { ...node };
    if (toolsChanged) {
      if (tools !== undefined && tools.length > 0) next.tools = tools;
      else delete next.tools;
    }
    if (settingsChanged) {
      if (toolSettings !== undefined) next.toolSettings = toolSettings;
      else delete next.toolSettings;
    }
    return next;
  });
  return changed ? { ...graph, nodes } : graph;
}

export function migrateGraph(graph: Graph): Graph {
  graph = stripRetiredAgentTools(graph);
  const migrateNode = (node: GraphNode): GraphNode => {
    if (node.kind === "trigger" && node.label === "Manual input") return { ...node, label: "Pipeline input" };
    // Retired inputs may contain expressions; don't evaluate them in saved graphs.
    if (node.kind === "fields.set" && (node.inputValues?.create !== undefined || node.inputModes?.create !== undefined)) {
      const inputValues = { ...node.inputValues };
      const inputModes = { ...node.inputModes };
      delete inputValues.create;
      delete inputModes.create;
      return { ...node, inputValues, inputModes };
    }
    return node;
  };
  const legacyTools = graph.nodes.filter(node => (node.kind as string) === "tools");
  if (legacyTools.length === 0) {
    const nodes = graph.nodes.map(migrateNode);
    return migrateForEachWiring(nodes.some((node, i) => node !== graph.nodes[i]) ? { ...graph, nodes } : graph);
  }
  const legacyIds = new Set(legacyTools.map(node => node.id));
  interface LegacyToolsNode { tools?: readonly string[] | undefined; toolSettings?: ToolSettings | undefined }
  const toolsOf = (node: GraphNode) => (node as unknown as LegacyToolsNode).tools ?? [];
  const settingsOf = (node: GraphNode) => (node as unknown as LegacyToolsNode).toolSettings;
  const nodes = graph.nodes.map((node): GraphNode => {
    if (node.kind !== "agent") return node;
    const mentioned = node.inputValues?.tools === undefined ? [] : templateNodeRefs(node.inputValues.tools);
    const sources = legacyTools.filter(tool =>
      graph.edges.some(edge => edge.from === tool.id && edge.to === node.id)
      || mentioned.includes(tool.label));
    const inputValues = { ...(node.inputValues ?? {}) };
    delete inputValues.tools;
    const mergedTools = [...(node.tools ?? [])];
    const mergedSettings: ToolSettings = { ...(node.toolSettings ?? {}) };
    for (const source of sources) {
      for (const kind of toolsOf(source)) {
        if (!mergedTools.includes(kind as ToolKind)) mergedTools.push(kind as ToolKind);
      }
      const sourceSettings = settingsOf(source);
      if (sourceSettings !== undefined) {
        for (const [kind, values] of Object.entries(sourceSettings)) {
          mergedSettings[kind] = { ...(mergedSettings[kind] ?? {}), ...values };
        }
      }
    }
    return {
      ...node,
      ...(mergedTools.length > 0 ? { tools: mergedTools } : {}),
      ...(Object.keys(mergedSettings).length > 0 ? { toolSettings: mergedSettings } : {}),
      inputValues: Object.keys(inputValues).length > 0 ? inputValues : undefined,
    };
  });
  // Bridge flow edges through the removed Tools node when it was an actual flow step.
  const bridges: GraphEdge[] = [];
  let bridgeIndex = 0;
  for (const tool of legacyTools) {
    const incoming = graph.edges.filter(edge => edge.to === tool.id);
    const outgoing = graph.edges.filter(edge => edge.from === tool.id && !legacyIds.has(edge.to));
    for (const into of incoming) {
      for (const out of outgoing) {
        const target = nodes.find(node => node.id === out.to);
        if (target === undefined || target.kind === "tools" || acceptsFlowInput(target) === false) continue;
        bridgeIndex += 1;
        const fromPort = edgeFlowPort(into);
        bridges.push({
          id: `migrated-${tool.id.slice(0, 8)}-${bridgeIndex}`.slice(0, 80),
          from: into.from, to: out.to,
          ...(fromPort === "out" ? {} : { fromPort }),
        });
      }
    }
  }
  const edges = graph.edges.filter(edge => !legacyIds.has(edge.from) && !legacyIds.has(edge.to));
  for (const bridge of bridges) {
    if (!edges.some(edge => edge.from === bridge.from && edge.to === bridge.to && edgeFlowPort(edge) === edgeFlowPort(bridge)))
      edges.push(bridge);
  }
  return migrateForEachWiring({
    ...graph, nodes: nodes.filter(node => !legacyIds.has(node.id)).map(migrateNode), edges,
  });
}

/**
 * Turns old For each graphs (body nodes selected with `loopId`, one `out` wire for after the loop)
 * into the explicit two-wire shape: `each` into the body and `items` after the loop. Idempotent.
 */
function migrateForEachWiring(graph: Graph): Graph {
  let nodes = graph.nodes;
  let edges = graph.edges;
  let changed = false;
  const loopIds = graph.nodes.filter(node => node.kind === "loop.for").map(node => node.id);
  // Older For each output branches used `results`; keep saved graphs and run snapshots working.
  const legacyBranchEdges = new Set(edges
    .filter(edge => edge.fromPort === FOR_EACH_LEGACY_RESULTS_BRANCH && loopIds.includes(edge.from))
    .map(edge => edge.id));
  if (legacyBranchEdges.size > 0) {
    edges = edges.map(edge => legacyBranchEdges.has(edge.id) ? { ...edge, fromPort: FOR_EACH_ITEMS_BRANCH } : edge);
    changed = true;
  }
  for (const loopId of loopIds) {
    const hasWiredBranch = edges.some(edge => edge.from === loopId
      && (edge.fromPort === FOR_EACH_ITEM_BRANCH || edge.fromPort === FOR_EACH_ITEMS_BRANCH));
    if (hasWiredBranch) continue;
    const body = new Set(nodes.filter(node => node.loopId === loopId).map(node => node.id));
    const outgoing = edges.filter(edge => edge.from === loopId);
    if (body.size === 0 && outgoing.length === 0) continue;

    // Drop any legacy feedback connection; the explicit branch handles iteration now.
    const withoutFeedback = edges.filter(edge => !(edge.to === loopId && edge.toPort === "next"));
    let rewired = withoutFeedback.map(edge => {
      if (edge.from !== loopId) return edge;
      if (edge.fromPort === FOR_EACH_ITEM_BRANCH || edge.fromPort === FOR_EACH_ITEMS_BRANCH) return edge;
      return { ...edge, fromPort: body.has(edge.to) ? FOR_EACH_ITEM_BRANCH : FOR_EACH_ITEMS_BRANCH };
    });
    changed = changed || rewired.length !== edges.length || rewired.some((edge, i) => edge !== withoutFeedback[i]);
    edges = rewired;

    const eachTargets = new Set(edges
      .filter(edge => edge.from === loopId && edge.fromPort === FOR_EACH_ITEM_BRANCH)
      .map(edge => edge.to));
    const incomingFromBody = new Set(edges
      .filter(edge => body.has(edge.from) && body.has(edge.to))
      .map(edge => edge.to));
    const entries = [...body].filter(id => !eachTargets.has(id) && !incomingFromBody.has(id));
    for (const [index, target] of entries.entries()) {
      let suffix = index + 1;
      let id = `loopwire-${loopId.slice(0, 8)}-each-${suffix}`.slice(0, 80);
      while (edges.some(edge => edge.id === id)) {
        suffix += 1;
        id = `loopwire-${loopId.slice(0, 8)}-each-${suffix}`.slice(0, 80);
      }
      edges = [...edges, { id, from: loopId, to: target, fromPort: FOR_EACH_ITEM_BRANCH }];
      changed = true;
    }

    if (nodes.some(node => node.loopId === loopId)) {
      nodes = nodes.map(node => {
        if (node.loopId !== loopId) return node;
        const { loopId: _legacyLoopId, ...rest } = node;
        return rest;
      });
      changed = true;
    }
  }
  return changed ? { ...graph, nodes, edges } : graph;
}

/** Resolve implicit ports in old run snapshots without rewriting the snapshot or its trace. */
export function ticketSnapshotGraph(graph: Graph, values: Record<string, string> | null, event?: TicketTrigger | null): Graph {
  const entry = runEntry(graph);
  const oldPayload = values?.number !== undefined && values.ticketNumber === undefined
    && (event || (entry && isTicketSource(entry.kind) && !entry.fields?.length));
  const oldSources = new Set(graph.edges.filter(edge => edge.fromPort === "number").map(edge => edge.from));
  // Get ticket details renamed its board-number output too; align wires from old snapshots.
  const legacyDetailEdges = new Set(graph.edges
    .filter(edge => edge.fromPort === "number"
      && graph.nodes.some(node => node.id === edge.from && isTicketDetail(node.kind)))
    .map(edge => edge.id));
  if (!oldPayload && !oldSources.size && !legacyDetailEdges.size) return graph;
  return {
    ...graph,
    nodes: graph.nodes.map(node =>
      isTicketSource(node.kind) && !node.fields?.length && (oldPayload || oldSources.has(node.id))
        ? { ...node, fields: legacyTicketFields } : node),
    ...(legacyDetailEdges.size > 0 && {
      edges: graph.edges.map(edge => legacyDetailEdges.has(edge.id) ? { ...edge, fromPort: "ticketNumber" } : edge),
    }),
  };
}

/** Pipeline input nodes that can be chosen as the start of a manual or direct call. */
export function manualInputNodes(graph: Graph): GraphNode[] {
  return graph.nodes.filter(node => nodeCatalog[node.kind]!.role === "manual");
}

/**
 * Resolves a Pipeline input node reference (node ID or unique label) inside a target graph.
 * @throws when the reference is missing, ambiguous or not a Pipeline input node.
 */
export function resolveInputNodeRef(graph: Graph, ref: string): GraphNode {
  const text = ref.trim();
  if (text === "") throw new Error("Choose a Pipeline input node.");
  const inputs = manualInputNodes(graph);
  const byId = inputs.find(node => node.id === text);
  if (byId !== undefined) return byId;
  const byLabel = inputs.filter(node => node.label === text);
  if (byLabel.length === 1) return byLabel[0]!;
  if (byLabel.length > 1) throw new Error(`Input node “${text}” is ambiguous — use its node ID.`);
  if (graph.nodes.some(node => node.id === text || node.label === text))
    throw new Error(`Node “${text}” is not a Pipeline input node.`);
  throw new Error(`No Pipeline input node named “${text}”.`);
}

/** A manual run uses manual inputs if present, otherwise previews the first ticket source. */
export function runEntry(graph: Graph, event?: TicketTrigger | null, inputNodeId?: string | null): GraphNode | undefined {
  if (event) return graph.nodes.find(n => n.kind === event);
  if (inputNodeId !== undefined && inputNodeId !== null && inputNodeId !== "") {
    const selected = manualInputNodes(graph).find(node => node.id === inputNodeId);
    if (selected !== undefined) return selected;
  }
  return graph.nodes.find(n => nodeCatalog[n.kind]!.entry) ?? graph.nodes.find(n => isTicketSource(n.kind) && !requiresEvent(n.kind));
}

/** A manual or child run must never manufacture a review event or approval decision. */
export function approvalOnly(graph: Graph): boolean {
  return graph.nodes.some(n => requiresEvent(n.kind)) && !runEntry(graph);
}

/**
 * Does a ticket source fire for this event and ticket? Named sources answer for their own event;
 * the general trigger also honours the events, types and columns configured on it. Empty lists
 * mean “any”, so a trigger stays useful before it is narrowed down.
 */
export function ticketSourceMatches(node: GraphNode, event: TicketTrigger, ticket: {
  boardId?: string; typeId?: string; statusId?: string; changedKeys?: string; approvalKey?: string;
}): boolean {
  const wildcard = definitionOf(node.kind)?.wildcard === true;
  if (node.kind !== event && !wildcard) return false;
  if (node.boardId !== undefined && node.boardId !== ticket.boardId) return false;
  if (isReviewTrigger(event)) return node.kind === event;
  if (isApprovalTrigger(event)) return node.kind === event && (!node.watchApproval || node.watchApproval === ticket.approvalKey);
  // Existing unfiltered general triggers should not start on newly added events unless chosen.
  if (wildcard && event === "ticket.actions_changed" && !node.events?.includes(event)) return false;
  if (event === "ticket.fields_changed") {
    if (wildcard && !node.events?.includes(event)) return false;
    if (node.watchField && !ticket.changedKeys?.split(",").includes(node.watchField)) return false;
  }
  if (node.kind === event && !wildcard) return true;
  if (node.events?.length && !node.events.includes(event)) return false;
  if (node.typeIds?.length && !(ticket.typeId !== undefined && node.typeIds.includes(ticket.typeId))) return false;
  if (node.statusIds?.length && !(ticket.statusId !== undefined && node.statusIds.includes(ticket.statusId))) return false;
  return true;
}

export function triggerFields(node: GraphNode | undefined): readonly TriggerField[] {
  if (node && isTicketSource(node.kind)) return node.fields?.length ? node.fields : ticketFields;
  return node && nodeCatalog[node.kind]!.role === "manual" ? node.fields ?? [] : [];
}

/** The one port through which a node result can be packed as JSON. */
export const JSON_INPUT = "json";

/** Ports a node produces as values; every producing node also packs them as `json`. */
export function nodeOutputs(node: GraphNode): readonly string[] {
  const definition = nodeCatalog[node.kind]!;
  if (definition.outputsFor !== undefined) return withJson(definition.outputsFor(node));
  const fields = triggerFields(node);
  return withJson(fields.length === 0 ? definition.outputs : fields.map(f => f.name));
}

/** Adds the packed `json` output beside a node's named outputs, unless it already speaks JSON. */
function withJson(outputs: readonly string[]): readonly string[] {
  return outputs.length === 0 || outputs.includes(JSON_INPUT) ? outputs : [...outputs, JSON_INPUT];
}

/** The template fields this node's kind offers, in the order its popup lists them. */
export function dynamicFieldsOf(node: GraphNode): readonly DynamicFieldSpec[] {
  return nodeCatalog[node.kind]!.dynamicFields ?? [];
}

/** Every `$name` the node's templates mention; kept for template diagnostics. */
export function dynamicVariables(node: GraphNode): string[] {
  const names: string[] = [];
  for (const field of dynamicFieldsOf(node))
    for (const name of templateVariables(node[field.key]))
      if (!names.includes(name)) names.push(name);
  return names;
}

/**
 * Input ports a node can configure in its popup. With the n8n-style flow model these are
 * parameters, not wire targets: each one takes literal text or a `{{ … }}` expression referencing
 * the previous node (`$json`), earlier nodes (`$('Node')`) or loop variables.
 */
export function configurableInputs(node: GraphNode): readonly string[] {
  const definition = nodeCatalog[node.kind]!;
  const ports = [
    ...definition.inputs,
    ...(definition.extraInputs?.(node) ?? []),
    ...(definition.requiredFor?.(node) ?? []),
  ];
  const unique: string[] = [];
  for (const port of ports) if (!unique.includes(port)) unique.push(port);
  return unique;
}

/** Every input port a node takes, including the legacy packed JSON input name. */
export function nodeInputs(node: GraphNode): readonly string[] {
  const own = configurableInputs(node);
  return own.includes(JSON_INPUT) ? own : [...own, JSON_INPUT];
}

/** Input ports a node expects values for; fallback from the previous step is allowed at run time. */
export function requiredInputs(node: GraphNode): readonly string[] {
  const definition = nodeCatalog[node.kind]!;
  const ports = [...(definition.requiredInputs ?? definition.inputs), ...(definition.requiredFor?.(node) ?? [])];
  const unique: string[] = [];
  for (const port of ports) if (!unique.includes(port)) unique.push(port);
  return unique;
}

/** True when a node kind accepts flow input and can run as a step. Triggers start flows instead. */
export function acceptsFlowInput(node: GraphNode): boolean {
  return nodeCatalog[node.kind]!.role === undefined;
}

/** Flow connectors are separate from the data fields available to expressions. */
export function flowOutputs(node: GraphNode): readonly string[] {
  if (node.kind === "switch") return [...(node.switchCases ?? []).map(c => c.id), "default"];
  const definition = nodeCatalog[node.kind]!;
  return definition.terminal ? [] : definition.flowBranches ?? ["out"];
}

const namedFlowPorts = new Set(Object.values(nodeCatalog).flatMap(definition => definition.flowBranches ?? []));

/** The branch a flow connection takes out of its source node: a branch label or the main `out`. */
export function edgeFlowPort(edge: Pick<GraphEdge, "fromPort">): string {
  const port = edge.fromPort;
  return port !== undefined && (namedFlowPorts.has(port) || isSwitchPort(port)) ? port : "out";
}

/** The runner and the run overlay must follow the same path, even when both paths rejoin. */
export function flowEdgeActive(edge: GraphEdge, step: NodeResult): boolean {
  if (step.kind === "switch") return step.outputs.route === edgeFlowPort(edge);
  if (step.kind === "loop.for") {
    // Both wires are active once the loop finishes; legacy snapshots may still carry an `out` wire.
    const port = edgeFlowPort(edge);
    return (step.outputs.items !== undefined || step.outputs.results !== undefined)
      && (port === FOR_EACH_ITEMS_BRANCH || port === FOR_EACH_ITEM_BRANCH || port === "out");
  }
  const branches = step.kind === undefined ? undefined : nodeCatalog[step.kind]?.flowBranches;
  if (branches === undefined) return true;
  const port = edgeFlowPort(edge);
  return branches.includes(port) && step.outputs[port] !== undefined;
}

/** Type of the value on a port: trigger fields are typed, and a kind may type its own ports. */
export function portType(node: GraphNode, port: string): PortType {
  const field = triggerFields(node).find(f => f.name === port);
  if (field !== undefined) return field.type;
  const declared = nodeCatalog[node.kind]!.portType?.(node, port);
  if (declared !== undefined) return declared;
  return port === JSON_INPUT && (configurableInputs(node).length > 0 || nodeOutputs(node).includes(JSON_INPUT)) ? "json" : "text";
}

/**
 * The object a node's `json` output carries: its named outputs with each value converted to the
 * kind its port promises, so `number` and `boolean` stay real JSON values and a `json` port is
 * parsed rather than embedded as text. The `json` port itself is left out — it *is* the object.
 */
export function packedOutputs(node: GraphNode, outputs: Record<string, string>): Record<string, unknown> {
  const packed: Record<string, unknown> = {};
  for (const [port, value] of Object.entries(outputs)) {
    if (port === JSON_INPUT || value === undefined) continue;
    const type = portType(node, port);
    const text = value.trim();
    if (type === "number") {
      const parsed = text === "" ? Number.NaN : Number(text);
      packed[port] = Number.isFinite(parsed) ? parsed : value;
    } else if (type === "boolean") {
      packed[port] = !(text === "" || text === "false" || text === "0" || text === "no" || text === "off");
    } else if (type === "json" || type === "array" || type === "approval_items") {
      try { packed[port] = JSON.parse(value); }
      catch { packed[port] = value; }
    } else packed[port] = value;
  }
  return packed;
}

/**
 * Validates the flow graph and returns its step-by-step execution order. Connections now define
 * execution flow (one flow input per node, fan-out and fan-in allowed), so the only structural
 * cycle left is a real flow cycle. Loop body membership stays on `loopId`; body nodes run inside
 * their controller's scope in flow order.
 */
export function executionOrder(graph: Graph, requireComplete: boolean): GraphNode[] {
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  if (nodes.size !== graph.nodes.length || new Set(graph.edges.map(e => e.id)).size !== graph.edges.length)
    throw new Error("Each node and each connection must have a unique ID.");
  for (const node of graph.nodes) {
    if (node.kind === "switch") {
      const problem = switchProblem(node.switchCases ?? [], node.inputValues ?? {}, requireComplete);
      if (problem) throw new Error(`${node.label}: ${problem}`);
    }
    if (requireComplete && node.kind === "approval.request" && (node.approvalMode ?? "create") === "create") {
      const items = node.reviewItems ?? [];
      if (!items.some(i => i.required)) throw new Error(`${node.label} needs a required review item.`);
      if (new Set(items.map(i => i.key)).size !== items.length || new Set(items.map(i => i.id)).size !== items.length)
        throw new Error(`${node.label} needs unique review items and keys.`);
    }
    const names = triggerFields(node).map(f => f.name);
    const reserved = node.kind === "trigger" ? names.find(isPipelineInputSystemField) : undefined;
    if (reserved) throw new Error(`“${reserved}” is a read-only system field on ${node.label}. Choose a different input name.`);
    if (new Set(names).size !== names.length) throw new Error(`Field names on ${node.label} must be unique.`);
    for (const field of dynamicFieldsOf(node)) {
      const problem = checkTemplate(node[field.key], `${field.label} on ${node.label}`);
      if (problem !== null) throw new Error(problem);
    }
    for (const [port, field] of Object.entries(node.inputValues ?? {})) {
      const problem = checkTemplate(field, `${port} input on ${node.label}`);
      if (problem !== null) throw new Error(problem);
    }
    if ((node.kind === "llm" || node.kind === "agent") && llmUsesFields(node)) {
      const problem = structuredFieldsProblem(node.jsonFields ?? [], { label: node.label });
      if (problem !== null) throw new Error(problem);
    }
  }
  for (const edge of graph.edges) {
    const from = nodes.get(edge.from);
    const to = nodes.get(edge.to);
    if (!from || !to) throw new Error("A connection refers to a missing node.");
    if (flowOutputs(from).length === 0)
      throw new Error(`${from.label} has no flow output to connect from.`);
    if (from.kind === "git.merge" && !flowOutputs(from).includes(edgeFlowPort(edge)))
      throw new Error(`Choose the Success or Conflict output on ${from.label}.`);
    if (from.kind === "switch" && !flowOutputs(from).includes(edgeFlowPort(edge)))
      throw new Error(`Choose an existing case or the Default output on ${from.label}.`);
    if (!acceptsFlowInput(to))
      throw new Error(`${to.label} starts a run and cannot receive a flow connection.`);
  }
  for (const node of graph.nodes) {
    if (node.loopId !== undefined) {
      const loop = nodes.get(node.loopId);
      if (loop === undefined || !isLoopKind(loop.kind))
        throw new Error(`${node.label} is set to run inside a loop that no longer exists.`);
      if (loop.id === node.id)
        throw new Error(`${node.label} cannot be inside its own loop body.`);
      if (nodeCatalog[node.kind]!.role !== undefined
        || (nodeCatalog[node.kind]!.terminal && node.kind !== "loop.result"))
        throw new Error(`${node.label} cannot run inside a loop body.`);
      const chain = new Set<string>([node.id]);
      let parent: string | undefined = node.loopId;
      while (parent !== undefined) {
        if (chain.has(parent)) throw new Error(`Loop body assignments form a cycle at ${node.label}.`);
        chain.add(parent);
        parent = nodes.get(parent)?.loopId;
      }
    }
  }
  const loopAnalysis = analyzeLoops(graph);
  for (const [nodeId, ownerId] of loopAnalysis.owners) {
    const node = nodes.get(nodeId);
    if (node === undefined || ownerId === null || ownerId === undefined) continue;
    const owner = nodes.get(ownerId);
    if (owner === undefined) continue;
    if (node.kind === "loop.result") {
      if (owner.kind !== "loop.for")
        throw new Error(`${node.label} can only be used inside a For each loop.`);
      continue;
    }
    if (nodeCatalog[node.kind]!.role !== undefined || nodeCatalog[node.kind]!.terminal)
      throw new Error(`${node.label} cannot run inside a ${owner.label} body.`);
  }
  for (const node of graph.nodes) {
    if (node.kind !== "loop.result") continue;
    const ownerId = loopAnalysis.owners.get(node.id);
    const owner = ownerId === null || ownerId === undefined ? undefined : nodes.get(ownerId);
    if (owner === undefined || owner.kind !== "loop.for")
      throw new Error(`${node.label} must be inside the For each body connected to an Each item output.`);
  }
  if (requireComplete && graph.nodes.length === 0)
    throw new Error("Add a node before running.");
  const ordered: GraphNode[] = [];
  const done = new Set<string>();
  while (ordered.length < nodes.size) {
    const ready = graph.nodes.find(n => !done.has(n.id)
      && (n.loopId === undefined || done.has(n.loopId))
      && graph.edges.every(e => e.to !== n.id || done.has(e.from)));
    if (!ready) throw new Error("This execution flow would create a cycle.");
    ordered.push(ready);
    done.add(ready.id);
  }
  // A template may read any *earlier* node by name via $('Node'); the name must exist and run first.
  const position = new Map(ordered.map((node, i) => [node.id, i]));
  const templatesOf = (node: GraphNode): { label: string; value: DynamicText | undefined }[] => [
    ...dynamicFieldsOf(node).map(field => ({ label: field.label, value: node[field.key] })),
    ...Object.entries(node.inputValues ?? {}).map(([port, value]) => ({ label: `${port} input`, value })),
  ];
  for (const node of ordered) {
    for (const field of templatesOf(node)) {
      for (const name of templateNodeRefs(field.value)) {
        const targets = ordered.filter(n => n.label === name);
        if (targets.length === 0)
          throw new Error(`${field.label} on ${node.label} reads “${name}”, but no node is named that.`);
        if (!targets.some(target => position.get(target.id)! < position.get(node.id)!))
          throw new Error(`${field.label} on ${node.label} reads “${name}”, which does not run before it.`);
      }
    }
  }
  return ordered;
}

export const pipelineName = z.string().trim().min(1).max(120);
export const pipelineStates = ["enabled", "disabled"] as const;
export const pipelineStateSchema = z.enum(pipelineStates);
export type PipelineState = z.infer<typeof pipelineStateSchema>;
export const DEFAULT_PIPELINE_ICON: TicketStatusIcon = "zap";
export const DEFAULT_PIPELINE_COLOR: TicketStatusColor = "indigo";
export const pipelineIconSchema = z.enum(ticketStatusIcons);
export const pipelineColorSchema = z.enum(ticketStatusColors);

/** Folder accents shown in the pipeline browser. */
export const pipelineFolderColors = ["slate", "indigo", "violet", "fuchsia", "rose", "amber", "emerald", "cyan", "sky"] as const;
export type PipelineFolderColor = (typeof pipelineFolderColors)[number];
export const pipelineFolderColorSchema = z.enum(pipelineFolderColors);
export const pipelineFolderName = z.string().trim().min(1).max(80);
export const pipelineFolderIconChoices = ["📁", "🚀", "🧩", "⚙️", "🧪", "📦", "🔍", "🐛", "✨", "🛡️", "📝", "🤖"] as const;

export const pipelineFolderSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  parentId: z.uuid().nullable(),
  name: z.string(),
  description: z.string(),
  color: pipelineFolderColorSchema,
  icon: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type PipelineFolder = z.infer<typeof pipelineFolderSchema>;

export const createPipelineFolderSchema = z.object({
  name: pipelineFolderName,
  parentId: z.uuid().nullable().optional(),
  description: z.string().trim().max(300).optional(),
  color: pipelineFolderColorSchema.optional(),
  icon: z.string().trim().max(16).optional(),
});
export type CreatePipelineFolderRequest = z.infer<typeof createPipelineFolderSchema>;

export const updatePipelineFolderSchema = z.object({
  name: pipelineFolderName.optional(),
  parentId: z.uuid().nullable().optional(),
  description: z.string().trim().max(300).optional(),
  color: pipelineFolderColorSchema.optional(),
  icon: z.string().trim().max(16).optional(),
}).refine(v => Object.keys(v).length > 0, "at least one field required");
export type UpdatePipelineFolderRequest = z.infer<typeof updatePipelineFolderSchema>;

export const movePipelineSchema = z.object({ folderId: z.uuid().nullable() });
export const positionPipelineSchema = z.object({
  folderId: z.uuid().nullable(),
  /** Insert before this pipeline in the target folder. */
  beforeId: z.uuid().nullable().optional(),
  /** Insert after this pipeline in the target folder. */
  afterId: z.uuid().nullable().optional(),
}).refine(v => !(v.beforeId != null && v.afterId != null), "Supply beforeId or afterId, not both.");
export const favoritePipelineSchema = z.object({ favorite: z.boolean() });

export const PIPELINE_RUN_RETENTION_MAX = 100_000;
/** Number of newest runs to keep per pipeline; 0 keeps every run. */
export const pipelineRunRetentionSchema = z.number().int().min(0).max(PIPELINE_RUN_RETENTION_MAX);

export const createPipelineSchema = z.object({
  name: pipelineName, state: pipelineStateSchema.optional(),
  /** The folder this pipeline starts in; null or omitted means Unfiled. */
  folderId: z.uuid().nullable().optional(),
  icon: pipelineIconSchema.optional(),
  color: pipelineColorSchema.optional(),
  runRetention: pipelineRunRetentionSchema.optional(),
});
export const editPipelineSchema = z.object({
  revision: z.number().int().positive(), name: pipelineName.optional(), graph: graphSchema.optional(),
  state: pipelineStateSchema.optional(),
  icon: pipelineIconSchema.optional(),
  color: pipelineColorSchema.optional(),
  runRetention: pipelineRunRetentionSchema.optional(),
  toolPresets: z.array(pipelineToolPresetSchema).max(PIPELINE_TOOL_PRESETS_LIMIT).optional(),
}).refine(v => v.name !== undefined || v.graph !== undefined || v.state !== undefined || v.icon !== undefined
  || v.color !== undefined || v.runRetention !== undefined || v.toolPresets !== undefined,
  "Supply a name, graph, state, icon, color, run retention or tool presets.");
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
export const startRunSchema = z.object({
  requestId: z.uuid(), revision: z.number().int().positive(),
  /** Legacy single-text input; graphs with trigger fields send `values` instead. */
  input: z.string().max(4000).optional(),
  values: z.record(key, z.string().max(8000)).optional(),
  /** Optional Pipeline input node that should start this run. */
  inputNodeId: key.optional(),
}).refine(v => v.input !== undefined || v.values !== undefined, "Supply input or values.");

/** An uploaded file, addressed by a same-origin URL usable in `<img src>`. */
export interface ProjectFile { id: string; name: string; contentType: string; size: number; url: string }

/** The newest run of a pipeline, enough to colour and time a list row. */
export interface LatestRun {
  id: string; number: number; status: PipelineRun["status"];
  createdAt: string; startedAt: string | null; finishedAt: string | null;
}
export interface PipelineSummary {
  id: string; name: string; revision: number; state: PipelineState;
  icon: TicketStatusIcon; color: TicketStatusColor;
  /** Folder the pipeline belongs to; null means root level. */
  folderId: string | null;
  favorite: boolean;
  /** Manual order within the pipeline's folder (lower comes first). */
  sortOrder: number;
  /** How many newest runs to keep; 0 keeps all runs. */
  runRetention: number;
  /** Only the list endpoint fills this in; single-pipeline reads leave it out. */
  latestRun?: LatestRun | null;
}

/** Values that seeded the trigger's ports; runs made before fields existed carry one text. */
export function runValues(run: Pick<PipelineRun, "input" | "values">): Record<string, string> {
  return run.values ?? { text: run.input };
}

/**
 * Validates a run's values against the trigger's declared fields and normalizes
 * them to strings, so downstream nodes keep receiving plain text.
 * @throws when a value does not match its field's type or is not a field at all
 */
export function normalizeRunValues(fields: readonly TriggerField[], values: Record<string, string>): Record<string, string> {
  const known = new Set(fields.map(f => f.name));
  for (const name of Object.keys(values))
    if (!known.has(name)) throw new Error(`“${name}” is not a field of the pipeline input node.`);
  const out: Record<string, string> = {};
  for (const field of fields) {
    const raw = values[field.name] ?? field.default ?? "";
    if (field.required === true && raw.trim() === "")
      throw new Error(`Field “${field.name}” is required.`);
    if (field.type === "boolean") {
      if (raw !== "" && raw !== "true" && raw !== "false") throw new Error(`Field “${field.name}” must be true or false.`);
      out[field.name] = raw === "true" ? "true" : "false";
    } else if (raw === "") {
      out[field.name] = "";
    } else if (field.type === "number" && !Number.isFinite(Number(raw))) {
      throw new Error(`Field “${field.name}” must be a number.`);
    } else if (field.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      throw new Error(`Field “${field.name}” must be a date (YYYY-MM-DD).`);
    } else out[field.name] = raw;
  }
  return out;
}
export interface Pipeline extends PipelineSummary {
  graph: Graph;
  /** Agent tool presets exposed by this pipeline. */
  toolPresets: PipelineToolPreset[];
}
/**
 * The results already produced when a step ran, keyed by node label: what `$('Node')` reads.
 * Used by the editor's preview so the rendered text matches what the worker saw.
 */
export function upstreamOf(results: NodeResult[]): Record<string, Record<string, unknown>> {
  const upstream: Record<string, Record<string, unknown>> = {};
  for (const step of results) {
    if (step.skipped === true) { upstream[step.label] = { json: {} }; continue; }
    const { json, ...named } = step.outputs;
    let packed: Record<string, unknown> = named;
    try {
      const parsed: unknown = json === undefined ? undefined : JSON.parse(json);
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed))
        packed = { ...named, ...(parsed as Record<string, unknown>) };
    } catch { /* keep the named ports */ }
    // Like the runner, expose typed input values on both $('Pipeline input') and its .json.
    upstream[step.label] = { ...(step.kind === "trigger" ? packed : named), json: packed };
  }
  return upstream;
}

/** One tool call an Agent made, kept for the run trace so the loop is not a black box. */
export interface AgentToolCall {
  /** The function name the model asked for. */
  name: string;
  /** Arguments as the model sent them (JSON text, possibly clipped for the trace). */
  arguments: string;
  /** What the tool answered the model (JSON text, possibly clipped for the trace). */
  result: string;
  ms: number;
  /** Which model turn produced the call, counting from 1. */
  turn: number;
  /** Set when the call targeted a pipeline tool, so logs can show the pipeline and child run. */
  pipeline?: {
    presetId: string;
    pipelineId: string;
    pipelineName: string;
    runId: string | null;
    runNumber: number | null;
    mode: "wait" | "queue";
  } | undefined;
}

export interface NodeResult {
  nodeId: string; kind?: NodeKind; label: string; inputs: Record<string, string>; outputs: Record<string, string>;
  /** Cumulative across all model turns, retries and loop iterations for this node. */
  usage?: TokenUsage;
  /** Agent nodes only: the tool calls made, in order. */
  tools?: AgentToolCall[];
  /** Agent nodes only: how many model turns the loop took. */
  turns?: number;
  /** Loop nodes only: how many iterations the controller executed. */
  iterations?: number;
  /** Memory nodes only: the entries this step was given, with their verification dates. */
  context?: { key: string; verifiedAt: string }[];
  skipped?: boolean;
  /** Wall-clock time the node took, in whole milliseconds. */
  ms?: number;
  /** Set on the node where the run stopped; the run itself carries the same message. */
  error?: string;
}
/** One recent run's log entry for the project-wide Run logs page. */
export interface RunLogEntry {
  id: string; pipelineId: string; pipelineName: string; number: number;
  status: PipelineRun["status"]; sourceEvent: TicketTrigger | null;
  createdAt: string; startedAt: string | null; finishedAt: string | null;
  error: string | null; log: string;
}
export interface PipelineRun {
  id: string; number: number; revision: number;
  sourceEvent: TicketTrigger | null;
  actionLabel?: string | null;
  /** Ticket whose run history and LLM usage include this run, whether linked at dispatch or during execution. */
  ticketId: string | null;
  /** Pipeline input node chosen to start the run; null keeps the legacy automatic entry behaviour. */
  inputNodeId: string | null;
  /** `interrupted` means the worker died mid-run: nothing was retried. */
  status: "queued" | "running" | "succeeded" | "failed" | "interrupted" | "cancelled";
  createdAt: string; input: string; values: Record<string, string> | null;
  /** The node the worker is inside; on an interrupted run, the node it died in. */
  currentNode: string | null; startedAt: string | null; finishedAt: string | null;
  results: NodeResult[]; error: string | null;
  /** Sum of model usage recorded in this run's node results. */
  usage?: TokenUsage | undefined;
  /** Runner metadata when executed through the agent runner protocol. */
  runnerId?: string | null;
  runnerImageDigest?: string | null;
  workspace?: Record<string, unknown> | null;
}
/** Request metadata is cheap to refresh; the full provider payload is fetched separately. */
export interface ModelHttpRequest {
  id: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  bodyBytes: number;
  startedAt: string;
  status: number | null;
  durationMs: number | null;
  error: string | null;
  responseHeaders: Record<string, string> | null;
  responseBytes: number | null;
}

/** A single run plus the immutable graph snapshot it executed. */
export interface PipelineRunDetail extends PipelineRun {
  parentRun?: RelatedRun | null;
  children?: RelatedRun[];
  graph: Graph;
  artifacts?: RunArtifactSummary[];
  metrics?: RunnerMetricSample[];
  log?: string;
  /** The user who requested the run (manual runs and ticket-event snapshot owners). */
  startedBy?: { id: string; name: string; email: string } | null;
}
export interface RelatedRun {
  id: string; pipelineId: string; name: string; number: number; status: PipelineRun["status"];
}

/** One run as the ticket page lists it: its own pipeline named, no trace attached. */
export interface TicketRun {
  actionLabel?: string | null;
  id: string; number: number; pipelineId: string; pipelineName: string;
  preventManualChanges: boolean;
  status: PipelineRun["status"]; sourceEvent: TicketTrigger | null; currentNode: string | null;
  createdAt: string; startedAt: string | null; finishedAt: string | null; error: string | null;
}

/** Recent rows for the ticket page, with totals across the full linked run history. */
export interface TicketRunSummary {
  runs: TicketRun[];
  runCount: number;
  pipelineCount: number;
  usage: TokenUsage | null;
}

/** A matching trigger or a later link node can request a lock for this run. */
export function ownsTicket(run: Pick<TicketRun, "status" | "preventManualChanges">): boolean {
  return run.preventManualChanges && (run.status === "queued" || run.status === "running");
}
