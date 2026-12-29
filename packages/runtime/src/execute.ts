import {
  analyzeLoops, configurableInputs, dynamicFieldsOf, executionOrder, expressionScope, flowEdgeActive, isLoopKind, isTicketSource,
  JSON_INPUT, nodeCatalog, nodeOutputs, normalizeRunValues, packedOutputs, renderTemplate, runEntry,
  requiresEvent, runTokenUsage, ticketSnapshotGraph, ticketSourceMatches,
  type AgentToolCall, type BranchCompareType, type BranchCondition, type DynamicText, type Graph, type GraphNode,
  type NodeResult, type TicketTrigger, type TokenUsage,
} from "@flowistry/core";
import { evaluateExpression } from "./expressions.js";
import { forItemText, parseForItems } from "./nodes/loops.js";
import { compareValues } from "./nodes/shared.js";
import {
  missingLlm, nodeHandlers,
  type LlmProvider, type NodeContext, type Ports, type RunData, type RunState, type RunTrace,
} from "./nodes/index.js";

/** Per-node results plus the message the run stopped on, if any. */
export interface RunOutcome { results: NodeResult[]; error: string | null; usage?: TokenUsage | undefined }

/** Tool calls are kept for the trace but clipped so a busy agent never bloats a run row. */
const TRACE_TEXT_LIMIT = 2_000;
/** The whole trace may hold this much; agent transcripts make the old 64 KiB too tight. */
const TRACE_BYTE_LIMIT = 256 * 1024;
const DEFAULT_MAX_ITERATIONS = 25;

const clipTraceText = (text: string): string =>
  text.length > TRACE_TEXT_LIMIT ? `${text.slice(0, TRACE_TEXT_LIMIT)}… (${text.length - TRACE_TEXT_LIMIT} more characters)` : text;

/** Copies a handler's diagnostics onto the step, bounding anything the model produced. */
function attachTrace(step: NodeResult, trace: RunTrace): void {
  if (trace.turns !== undefined) step.turns = trace.turns;
  if (trace.context !== undefined && trace.context.length > 0) step.context = trace.context;
  if (trace.tools !== undefined && trace.tools.length > 0)
    step.tools = trace.tools.map((call): AgentToolCall => ({
      ...call, arguments: clipTraceText(call.arguments), result: clipTraceText(call.result),
    }));
}

/** One JSON value as the text an expression/port carries: strings stay, objects travel re-encoded. */
function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error) return err.message;
  if (err !== null && typeof err === "object" && "message" in err && typeof (err as { message?: unknown }).message === "string")
    return (err as { message: string }).message;
  return fallback;
}

function jsonText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** Explicit For each output values are JSON when valid; plain text is kept as a string. */
function parseLoopResultValue(raw: string): unknown {
  const text = raw.trim();
  if (text === "") return raw;
  try { return JSON.parse(text); } catch { return raw; }
}

/** Live progress hooks, used by the worker to publish what it is doing right now. */
export interface RunProgress {
  /** Fires just before a node executes; skipped nodes never start. */
  started?(node: GraphNode): void | Promise<void>;
  /** Fires once per node, including the one that failed. */
  finished?(step: NodeResult): void | Promise<void>;
}

export type { LlmProvider, Ports, RunData };
export type { TicketChanges, TicketDetails, TicketEditor, TicketReader } from "./nodes/index.js";

/** A node result kept for expression resolution and for choosing the "previous step" of a flow. */
interface ResultContext {
  node: GraphNode;
  outputs: Ports;
  named: Record<string, unknown>;
  top: Record<string, unknown>;
  jsonVal: unknown;
  seq: number;
}

/** The object an immediate previous node passes as `$json`, plus its named output map. */
function createContext(node: GraphNode, outputs: Ports, seq: number): ResultContext {
  const named = packedOutputs(node, outputs);
  const raw = outputs[JSON_INPUT];
  let jsonVal: unknown = named;
  if (raw !== undefined) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed))
        jsonVal = { ...named, ...(parsed as Record<string, unknown>) };
      else jsonVal = parsed;
    } catch { jsonVal = raw; }
  }
  const top = jsonVal !== null && typeof jsonVal === "object" && !Array.isArray(jsonVal)
    ? jsonVal as Record<string, unknown>
    : named;
  return { node, outputs, named, top, jsonVal, seq };
}

/** The value a loop body hands back as its iteration result. */
function primaryText(ctx: ResultContext): string {
  if (ctx.outputs.text !== undefined) return ctx.outputs.text;
  const named = Object.entries(ctx.outputs).filter(([key, value]) => key !== JSON_INPUT && value !== undefined);
  if (named.length === 1) return named[0]![1]!;
  if (ctx.jsonVal !== undefined) return jsonText(ctx.jsonVal);
  return "";
}

/**
 * Resolves a node's input parameters from its popup values (literal text or `{{ expressions }}`).
 * `$json` is the previous step's output object; earlier results are read as `$('Node')`, and inner
 * `$name` variables are its input ports, previous fields and loop variables.
 */
function resolveInputs(
  node: GraphNode, prev: ResultContext | undefined, loopVars: Record<string, string>,
  upstream: Record<string, Record<string, unknown>>, clock: { now: string; today: string },
) {
  const scopeValues: Record<string, string> = {};
  if (prev !== undefined) {
    if (prev.top !== undefined && prev.top !== null && typeof prev.top === "object")
      for (const [key, value] of Object.entries(prev.top)) scopeValues[key] = jsonText(value);
    scopeValues[JSON_INPUT] = jsonText(prev.jsonVal ?? {});
  }
  for (const [key, value] of Object.entries(loopVars)) scopeValues[key] = value;
  if (!Object.hasOwn(scopeValues, JSON_INPUT)) scopeValues[JSON_INPUT] = "{}";
  let scope = expressionScope(scopeValues, clock, upstream);
  const inputs: Ports = {};
  const fields = dynamicFieldsOf(node);
  const fieldByKey = new Map(fields.map(field => [field.key as string, field]));
  const declared = configurableInputs(node);
  for (const port of declared) {
    if (port === "next" && isLoopKind(node.kind)) continue;
    // Switch evaluates case expressions in order and stops at the first match.
    if (node.kind === "switch" && port !== "input1") continue;
    const dynamic = fieldByKey.get(port);
    const template = dynamic !== undefined
      ? node[dynamic.key] as DynamicText | undefined
      : node.inputValues?.[port];
    let value: string | undefined;
    if (template !== undefined) {
      try { value = renderTemplate(template, scope, evaluateExpression); }
      catch (err) {
        throw new Error(`${dynamic?.label ?? `${port} input`}: ${errorMessage(err, "expression failed")}`);
      }
    } else if (port === "branch" && node.branch !== undefined && node.kind.startsWith("git.")) {
      // An explicit push destination must take precedence over the preceding merge's branch.
      value = node.branch;
    } else if ((node.kind.startsWith("fields.") || node.kind.startsWith("artifact.") || node.kind === "pipeline.execute")
      && port !== "ticketId") {
      // Optional handoff parameters (especially version, create and path) must be explicit.
      continue;
    } else if (node.kind.startsWith("review.") || node.kind === "http.request" || node.kind === "git.merge"
      || node.kind === "approval.item" || node.kind === "approval.request" || node.kind === "ticket.link_run"
      || node.kind.startsWith("ticket.action_") || node.kind === "ticket.create" || (node.kind === "ticket.edit" && port === "labels")) {
      // These actions require explicit parameters, including the ticket to link.
      continue;
    } else {
      value = fallbackInput(prev, port, node);
    }
    if (value !== undefined) {
      inputs[port] = value;
      scopeValues[port] = value;
      scope = expressionScope(scopeValues, clock, upstream);
    }
  }
  // Template-only fields (system prompt, comparison value, etc.) render after the named inputs.
  for (const field of fields) {
    if (declared.includes(field.key)) continue;
    const template = node[field.key] as DynamicText | undefined;
    if (template === undefined) continue;
    let value: string;
    try { value = renderTemplate(template, scope, evaluateExpression); }
    catch (err) { throw new Error(`${field.label}: ${errorMessage(err, "expression failed")}`); }
    inputs[field.key] = value;
    scopeValues[field.key] = value;
    scope = expressionScope(scopeValues, clock, upstream);
  }
  return { inputs, renderInput: (template: DynamicText) => renderTemplate(template, scope, evaluateExpression) };
}

/** A parameter left empty inherits the previous step's obvious output (n8n-style main item). */
function fallbackInput(prev: ResultContext | undefined, port: string, target?: GraphNode): string | undefined {
  if (prev === undefined) return undefined;
  // Unconfigured clones must still use the repository default after a merge or pipeline input.
  if (target?.kind === "git.clone" && port === "sourceBranch") return undefined;
  if (prev.top !== undefined && prev.top !== null && Object.hasOwn(prev.top, port)) return jsonText(prev.top[port]);
  if (port === JSON_INPUT) return prev.jsonVal === undefined ? undefined : jsonText(prev.jsonVal);
  // A For each output connected directly to its loop collects the current item.
  if (port === "value" && target?.kind === "loop.result" && prev.node.kind === "loop.for"
    && prev.top !== undefined && prev.top !== null && Object.hasOwn(prev.top, "item"))
    return jsonText(prev.top.item);
  // Log value (and any explicit `value` input) prefers the full previous step object over its text.
  if (port === "value" && prev.jsonVal !== undefined) return jsonText(prev.jsonVal);
  if (port === "value" && prev.outputs.text !== undefined) return prev.outputs.text;
  const primary = ["text", "input1", "first", "prompt", "items", "start", "value", "state", "checklist", "message", "command"];
  if (primary.includes(port)) {
    if (prev.outputs.text !== undefined) return prev.outputs.text;
    if (prev.jsonVal !== undefined && (typeof prev.jsonVal !== "object" || Array.isArray(prev.jsonVal)
      || port === "items" || port === "checklist" || port === "start" || port === "value" || port === "state"))
      return jsonText(prev.jsonVal);
  }
  if ((port === "tools" || port === "items" || port === "checklist")
    && prev.jsonVal !== undefined && typeof prev.jsonVal === "object")
    return JSON.stringify(prev.jsonVal);
  return undefined;
}

/**
 * Runs the graph as a step-by-step execution flow. Flow connections decide which nodes run and in
 * what order; data no longer travels over wires. Each node configures its inputs as literal text or
 * expressions: `$json` is the previous step's packed output, `$('Node')` reads any earlier node,
 * and loop bodies also receive `$item`/`$index`/`$state`/`$value`/`$items`. Branching nodes
 * activate only the matching named flow connection. Loop controllers run their assigned
 * body scope in flow order on each iteration, feeding the last body result into the next pass.
 */
export async function execute(graph: Graph, values: Ports, llm?: LlmProvider, progress?: RunProgress,
  event?: TicketTrigger | null, data: RunData = {}, inputNodeId?: string | null): Promise<RunOutcome> {
  const results = new Map<string, NodeResult>();
  const contexts = new Map<string, ResultContext>();
  const stepBytes = new Map<string, number>();
  const runBegan = new Date();
  const clock = { now: runBegan.toISOString(), today: runBegan.toISOString().slice(0, 10) };
  const runState: RunState = {};
  const upstream: Record<string, Record<string, unknown>> = {};
  let bytes = 0;
  let seq = 0;
  const snapshot = ticketSnapshotGraph(graph, values, event);
  const ordered = executionOrder(snapshot, true);
  const analysis = analyzeLoops(snapshot);
  const manualEntry = event ? undefined : runEntry(snapshot, null);

  function storeStep(step: NodeResult): void {
    const size = Buffer.byteLength(JSON.stringify(step));
    bytes += size - (stepBytes.get(step.nodeId) ?? 0);
    stepBytes.set(step.nodeId, size);
    results.set(step.nodeId, step);
  }

  function publishContext(node: GraphNode, outputs: Ports): ResultContext {
    const ctx = createContext(node, outputs, ++seq);
    contexts.set(node.id, ctx);
    upstream[node.label] = { ...ctx.top, json: ctx.jsonVal };
    return ctx;
  }

  async function executeNode(node: GraphNode, prev: ResultContext | undefined, scopeVars: Record<string, string>):
    Promise<{ step: NodeResult; context: ResultContext | undefined; error: string | undefined }> {
    const spec = nodeCatalog[node.kind]!;
    const step: NodeResult = { nodeId: node.id, kind: node.kind, label: node.label, inputs: {}, outputs: {} };
    await progress?.started?.(node);
    const stepBegan = performance.now();
    // The server replaces a loop body's previous result by node ID. Carry its counters forward.
    const trace: RunTrace = {};
    const priorUsage = results.get(node.id)?.usage;
    if (priorUsage) trace.usage = priorUsage;
    let failure: string | undefined;
    try {
      const { inputs, renderInput } = resolveInputs(node, prev, scopeVars, upstream, clock);
      step.inputs = inputs;
      let seed = values;
      // Migrated ticket-created triggers retain their old custom output names and title mapping.
      if (event && !requiresEvent(event) && isTicketSource(node.kind) && node.fields?.length) {
        const configured = snapshot.nodes.find(n => n.id === node.id)?.fields;
        if (node.kind === event && configured?.length) {
          const text = configured.find(field => field.type === "text" || field.type === "markdown");
          seed = normalizeRunValues(configured, text ? { [text.name]: values.title ?? "" } : {});
        } else if (configured?.some(f => f.name === "number") && values.ticketNumber !== undefined) {
          seed = { ...values, number: values.ticketNumber };
        }
      }
      if (isLoopKind(node.kind)) {
        // Reserve this node's place in the trace before its body nodes finish.
        results.set(node.id, step);
        const outcome = node.kind === "loop.for"
          ? await runForLoop(node, inputs, scopeVars)
          : await runWhileLoop(node, inputs, scopeVars);
        step.outputs = outcome.outputs;
        step.iterations = outcome.iterations;
      } else {
        const context: NodeContext = {
          node, inputs, seed: spec.role !== undefined ? seed : inputs, data, clock, trace, llm: llm ?? missingLlm,
          run: runState, renderInput,
        };
        step.outputs = await nodeHandlers[node.kind]!(context);
        attachTrace(step, trace);
      }
    } catch (err) {
      failure = err instanceof Error ? err.message : "Node failed.";
      const attached = (err as { outputs?: Ports } | null)?.outputs;
      if (attached !== undefined && attached !== null) step.outputs = attached;
    }
    // Keep usage even when later validation, tools or model calls failed.
    if (trace.usage) step.usage = trace.usage;
    step.ms = Math.max(1, Math.round(performance.now() - stepBegan));
    if (failure !== undefined) step.error = failure;
    // Every producing node also exposes a packed json output, matching old snapshots and $('Node').json.
    if (nodeOutputs(node).includes(JSON_INPUT) && step.outputs[JSON_INPUT] === undefined && failure === undefined) {
      step.outputs[JSON_INPUT] = JSON.stringify(packedOutputs(node, step.outputs));
    }
    let context: ResultContext | undefined;
    if (failure === undefined) {
      if (spec.passthrough === true && prev !== undefined) {
        context = { ...prev, node, seq: ++seq };
        contexts.set(node.id, context);
        upstream[node.label] = { ...prev.top, json: prev.jsonVal };
      } else {
        context = publishContext(node, step.outputs);
      }
    }
    storeStep(step);
    await progress?.finished?.(step);
    return { step, context, error: failure };
  }

  async function runForLoop(node: GraphNode, inputs: Ports, scopeVars: Record<string, string>):
    Promise<{ outputs: Ports; iterations: number }> {
    const items = parseForItems(inputs.items);
    const hasBody = ordered.some(entry => analysis.owners.get(entry.id) === node.id);
    if (items.length > 0 && !hasBody)
      throw new Error(`For each “${node.label}” has no body — connect its Each item output to the nodes to run per item.`);
    let currentState = inputs.start ?? "";
    const collected: unknown[] = [];
    for (let index = 0; index < items.length; index += 1) {
      const live: Ports = {
        item: forItemText(items[index]),
        index: String(index),
        state: currentState,
        items: JSON.stringify(collected),
        done: "",
      };
      const liveCtx = publishContext(node, live);
      // Keep `$results` as a legacy alias for loop bodies created before the output was renamed.
      const bodyVars = { ...scopeVars, ...live, results: JSON.stringify(collected) };
      const body = await runScope(node.id, bodyVars, liveCtx);
      if (body.error !== null) throw new Error(body.error);
      let value: unknown;
      if (body.collected !== undefined) {
        value = parseLoopResultValue(body.collected);
        currentState = typeof value === "string" ? value : JSON.stringify(value);
      } else if (body.last !== undefined) {
        // Legacy loops without a For each output keep collecting the last body node's text.
        const feedback = primaryText(body.last);
        value = feedback;
        currentState = feedback;
      } else {
        value = currentState;
      }
      collected.push(value);
    }
    return {
      outputs: {
        item: "",
        index: "",
        state: "",
        items: JSON.stringify(collected),
        done: currentState,
      },
      iterations: items.length,
    };
  }

  async function runWhileLoop(node: GraphNode, inputs: Ports, scopeVars: Record<string, string>):
    Promise<{ outputs: Ports; iterations: number }> {
    const condition = (node.condition as BranchCondition | undefined) ?? "notBlank";
    const compareType = (node.compareType as BranchCompareType | undefined) ?? "text";
    const right = inputs.compareText ?? "";
    const maxIterations = node.maxIterations ?? DEFAULT_MAX_ITERATIONS;
    let current = inputs.start ?? "";
    let count = 0;
    while (compareValues(condition, compareType, current, right)) {
      if (count >= maxIterations)
        throw new Error(`While stopped after ${maxIterations} iterations — the condition is still true. Increase Max iterations or change the loop body.`);
      const live: Ports = { value: current, iterations: String(count), done: "" };
      const liveCtx = publishContext(node, live);
      const bodyVars = { ...scopeVars, ...live };
      const body = await runScope(node.id, bodyVars, liveCtx);
      if (body.error !== null) throw new Error(body.error);
      current = body.last !== undefined ? primaryText(body.last) : current;
      count += 1;
    }
    return {
      outputs: { value: "", iterations: String(count), done: current },
      iterations: count,
    };
  }

  /** Runs one scope (top-level or a loop body) following active flow connections in order. */
  async function runScope(owner: string | null, scopeVars: Record<string, string>, startPrev?: ResultContext):
    Promise<{ error: string | null; last: ResultContext | undefined; collected?: string }> {
    const scopeNodes = ordered.filter(node => (analysis.owners.get(node.id) ?? null) === owner);
    const scopeIds = new Set(scopeNodes.map(node => node.id));
    const scopeEdges = snapshot.edges.filter(edge => {
      if (!scopeIds.has(edge.to)) return false;
      if (owner === null) return scopeIds.has(edge.from);
      return scopeIds.has(edge.from) || edge.from === owner;
    });
    const activeEdges = new Set<string>();
    const startIds = new Set<string>();
    if (owner === null) {
      if (event) {
        for (const node of scopeNodes)
          if (isTicketSource(node.kind) && ticketSourceMatches(node, event, values)) startIds.add(node.id);
      } else {
        const selected = inputNodeId === undefined || inputNodeId === null || inputNodeId === ""
          ? undefined
          : scopeNodes.find(node => node.id === inputNodeId && nodeCatalog[node.kind]!.role === "manual");
        if (selected !== undefined) {
          startIds.add(selected.id);
        } else if (inputNodeId !== undefined && inputNodeId !== null && inputNodeId !== "") {
          throw new Error(`Selected Pipeline input node “${inputNodeId}” was not found in this flow.`);
        } else {
          const manual = scopeNodes.filter(node => nodeCatalog[node.kind]!.role === "manual");
          const ticketSources = scopeNodes.filter(node => isTicketSource(node.kind) && !requiresEvent(node.kind));
          if (manual.length > 0) for (const node of manual) startIds.add(node.id);
          else if (ticketSources.length > 0) for (const node of ticketSources) startIds.add(node.id);
          else if (scopeNodes.some(node => requiresEvent(node.kind))) throw new Error("This flow requires a matching event.");
          else for (const node of scopeNodes)
            if (!scopeEdges.some(edge => edge.to === node.id)) startIds.add(node.id);
        }
      }
    } else {
      const entries = scopeEdges.filter(edge => edge.from === owner);
      if (entries.length > 0) for (const edge of entries) startIds.add(edge.to);
      else for (const node of scopeNodes)
        if (!scopeEdges.some(edge => edge.to === node.id && edge.from !== owner)) startIds.add(node.id);
    }
    let last: ResultContext | undefined;
    let collected: string | undefined;
    for (const node of scopeNodes) {
      const spec = nodeCatalog[node.kind]!;
      const isStart = startIds.has(node.id);
      const incoming = scopeEdges.filter(edge => edge.to === node.id);
      const activeIncoming = incoming.filter(edge => activeEdges.has(edge.id));
      if (spec.role !== undefined) {
        if (!isStart) continue;
      } else if (!isStart && activeIncoming.length === 0) continue;
      let prev: ResultContext | undefined;
      if (activeIncoming.length > 0) {
        for (const edge of activeIncoming) {
          const candidate = contexts.get(edge.from);
          if (candidate !== undefined && (prev === undefined || candidate.seq > prev.seq)) prev = candidate;
        }
      } else if (isStart) {
        prev = startPrev ?? (owner !== null ? contexts.get(owner) : undefined);
      }
      const result = await executeNode(node, prev, scopeVars);
      if (result.error !== undefined) return { error: result.error, last, ...(collected !== undefined ? { collected } : {}) };
      if (node.kind === "loop.result") collected = result.step.inputs.value ?? "";
      if (result.context !== undefined) last = result.context;
      for (const edge of scopeEdges) {
        if (edge.from === node.id && flowEdgeActive(edge, result.step)) activeEdges.add(edge.id);
      }
    }
    void manualEntry;
    return { error: null, last, ...(collected !== undefined ? { collected } : {}) };
  }

  const top = await runScope(null, {});
  if (top.error === null) {
    // Nodes on untaken paths did not execute; record them as skipped for the run overlay/inspector.
    for (const node of ordered) {
      if (results.has(node.id)) continue;
      const step: NodeResult = {
        nodeId: node.id, kind: node.kind, label: node.label, inputs: {}, outputs: {}, skipped: true,
      };
      results.set(node.id, step);
      upstream[node.label] = { json: {} };
      await progress?.finished?.(step);
    }
  }
  const steps = [...results.values()];
  return { results: steps, error: top.error, usage: runTokenUsage(steps) };
}
