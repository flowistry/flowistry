import {
  addTokenUsage, DEFAULT_AGENT_MESSAGE_LIMIT, DEFAULT_SYSTEM_PROMPT, openAiTools, pipelineToolKey, resolveToolSettings,
  selectedTools, toolByFunctionName,
  type AgentChecklistItem, type AgentChecklistStatus, type AgentToolCall, type ChatMessage, type OpenAiTool,
  type PipelineToolDefinition, type ToolSettingsValues,
} from "@flowistry/core";
import { toolHandlers } from "../tools/index.js";
import { runPipelineTool } from "../tools/pipeline.js";
import { structuredOutput } from "./structured-output.js";
import type { LlmChatOptions, NodeContext, Ports } from "./types.js";

/** How many model↔tool turns an agent takes by default before it must answer. */
const DEFAULT_MAX_STEPS = 8;
/** Per-model-call timeout when the node leaves Timeout empty; agent turns often run long. */
const DEFAULT_STEP_TIMEOUT_SECONDS = 120;
const CHECKLIST_TOOL_NAME = "update_checklist";
const CHECKLIST_STATUSES: readonly AgentChecklistStatus[] = ["pending", "in_progress", "done"];
const EVIDENCE_LIMIT = 500;

/** The one tool an Agent always gets alongside its wired tools when it has a completion checklist. */
const CHECKLIST_TOOL: OpenAiTool = {
  type: "function",
  function: {
    name: CHECKLIST_TOOL_NAME,
    description:
      "Update one completion checklist item's status. Call this when you start or finish an item. "
      + "Marking an item done requires concrete evidence; the agent cannot give its final answer "
      + "while any checklist item is not done.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "string", description: "Checklist item id, such as item-1." },
        status: { type: "string", enum: ["pending", "in_progress", "done"], description: "The item's new status." },
        evidence: {
          type: "string",
          description: "Concrete proof the item is done (file path, command, test result or observation). Required for done.",
        },
      },
      required: ["id", "status"],
    },
  },
};

const clip = (text: string, limit: number): string =>
  text.length > limit ? `${text.slice(0, limit)}…` : text;

/** The model-facing state of the checklist, included in every update_checklist result. */
function checklistPayload(items: readonly AgentChecklistItem[], ok: boolean) {
  const done = items.filter(item => item.status === "done").length;
  return {
    ok,
    done,
    total: items.length,
    remaining: items.filter(item => item.status !== "done").map(item => ({
      id: item.id, text: item.text, status: item.status,
    })),
    checklist: items.map(item => ({
      id: item.id, text: item.text, status: item.status,
      ...(item.evidence !== undefined && { evidence: item.evidence }),
    })),
  };
}

/** Validates and applies one update_checklist call; failures go back to the model as data. */
function updateChecklist(
  raw: string, items: readonly AgentChecklistItem[], turn: number,
): { items: AgentChecklistItem[]; result: string } {
  const failed = (error: string) => ({
    items: [...items],
    result: JSON.stringify({ ...checklistPayload(items, false), error }),
  });
  let parsed: unknown;
  try { parsed = raw.trim() === "" ? {} : JSON.parse(raw); }
  catch { return failed("The update_checklist arguments are not valid JSON."); }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed))
    return failed("The update_checklist arguments must be a JSON object.");
  const args = parsed as Record<string, unknown>;
  const id = typeof args.id === "string" ? args.id.trim() : "";
  const index = items.findIndex(item => item.id === id);
  if (index === -1)
    return failed(`Unknown checklist item id “${id || "(missing)"}”. Use one of: ${items.map(item => item.id).join(", ")}.`);
  const status = args.status;
  if (typeof status !== "string" || !CHECKLIST_STATUSES.includes(status as AgentChecklistStatus))
    return failed("The status must be one of: pending, in_progress, done.");
  const rawEvidence = args.evidence;
  if (rawEvidence !== undefined && rawEvidence !== null && typeof rawEvidence !== "string")
    return failed("The evidence must be text.");
  const evidence = typeof rawEvidence === "string" ? rawEvidence.trim() : "";
  if (status === "done" && evidence === "")
    return failed("Marking an item done requires concrete evidence in the evidence field.");
  const next: AgentChecklistItem = {
    ...items[index]!, status: status as AgentChecklistStatus, updatedTurn: turn,
  };
  if (evidence !== "") next.evidence = clip(evidence, EVIDENCE_LIMIT);
  else delete next.evidence;
  const updated = items.map((item, i) => (i === index ? next : item));
  return { items: updated, result: JSON.stringify(checklistPayload(updated, true)) };
}

interface ParsedTools {
  tools: OpenAiTool[];
  configs: Map<string, ToolSettingsValues>;
}

/**
 * Reads the tools array wired into the agent. It is the provider-ready shape a Tools node emits;
 * every function in it must be one this build can actually run, so a hand-built array cannot ask
 * for a tool that has no handler. `x-flowistry` settings metadata is extracted and removed before
 * the tool definitions are sent to the provider.
 */
function readTools(raw: string | undefined, pipelineTools: Readonly<Record<string, PipelineToolDefinition>> = {}): ParsedTools {
  if (raw === undefined || raw.trim() === "") return { tools: [], configs: new Map() };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error("The tools input is not valid JSON."); }
  if (!Array.isArray(parsed)) throw new Error("The tools input must be a JSON array of tool definitions.");
  const tools: OpenAiTool[] = [];
  const configs = new Map<string, ToolSettingsValues>();
  parsed.forEach((entry, index) => {
    const tool = entry as Record<string, unknown>;
    const fn = tool.function as { name?: unknown } | undefined;
    const name = fn?.name;
    if (typeof name !== "string" || name === "")
      throw new Error(`Tool ${index + 1} in the tools array has no function name.`);
    let settingsRaw: Record<string, unknown> | undefined;
    let metaKind: string | undefined;
    const meta = tool["x-flowistry"];
    if (meta !== undefined) {
      if (meta === null || typeof meta !== "object" || Array.isArray(meta))
        throw new Error(`Tool ${index + 1} (${name}) has invalid x-flowistry metadata.`);
      const metaObject = meta as { kind?: unknown; settings?: unknown };
      if (metaObject.kind !== undefined) {
        if (typeof metaObject.kind !== "string" || metaObject.kind === "")
          throw new Error(`Tool ${index + 1} (${name}) has invalid x-flowistry metadata.`);
        metaKind = metaObject.kind;
      }
      if (metaObject.settings !== undefined) {
        if (metaObject.settings === null || typeof metaObject.settings !== "object" || Array.isArray(metaObject.settings))
          throw new Error(`Tool ${index + 1} (${name}) has invalid settings metadata.`);
        settingsRaw = metaObject.settings as Record<string, unknown>;
      }
    }
    const definition = toolByFunctionName(name);
    if (definition !== undefined && metaKind !== undefined && metaKind !== definition.kind)
      throw new Error(`Tool ${index + 1} (${name}) has metadata for the wrong tool kind.`);
    const pipelineTool = definition === undefined && metaKind !== undefined ? pipelineTools[metaKind] : undefined;
    if (definition === undefined && pipelineTool === undefined)
      throw new Error(`The tools array offers “${name}”, but this Flowistry build has no such tool.`);
    const toolKey = definition?.kind ?? pipelineTool!.key;
    configs.set(toolKey, resolveToolSettings(definition ?? { settings: pipelineTool!.settings }, settingsRaw));
    const clean: Record<string, unknown> = { ...tool };
    delete clean["x-flowistry"];
    tools.push(clean as unknown as OpenAiTool);
  });
  return { tools, configs };
}

/** Runs one call and turns failure into a result the model can read and recover from. */
async function runToolCall(
  call: { name: string; arguments: string }, data: NodeContext["data"], configs: Map<string, ToolSettingsValues>,
  clock: NodeContext["clock"], root: string | undefined,
): Promise<string> {
  const definition = toolByFunctionName(call.name);
  const pipelineTool = definition === undefined
    ? Object.values(data.pipelineTools ?? {}).find(tool => tool.name === call.name) : undefined;
  if (definition === undefined && pipelineTool === undefined)
    return JSON.stringify({ error: `This build has no tool named “${call.name}”.` });
  let args: unknown;
  try { args = call.arguments.trim() === "" ? {} : JSON.parse(call.arguments); }
  catch { return JSON.stringify({ error: "The tool arguments are not valid JSON." }); }
  if (args === null || typeof args !== "object" || Array.isArray(args))
    return JSON.stringify({ error: "The tool arguments must be a JSON object." });
  try {
    const config = configs.get(definition?.kind ?? pipelineTool!.key) ?? {};
    const result = pipelineTool !== undefined
      ? await runPipelineTool(pipelineTool, args as Record<string, unknown>, config, data)
      : await toolHandlers[definition!.kind]!({
        arguments: args as Record<string, unknown>,
        data,
        config,
        root,
        clock,
      });
    return JSON.stringify(result ?? null);
  } catch (err) {
    return JSON.stringify({ error: err instanceof Error ? err.message : "The tool failed." });
  }
}

function pipelineCallMeta(
  tool: PipelineToolDefinition, result: string, fallbackMode: "wait" | "queue",
): NonNullable<AgentToolCall["pipeline"]> {
  let runId: string | null = null;
  let runNumber: number | null = null;
  let mode: "wait" | "queue" = fallbackMode;
  try {
    const parsed = JSON.parse(result) as { runId?: unknown; runNumber?: unknown; mode?: unknown };
    if (typeof parsed.runId === "string") runId = parsed.runId;
    if (typeof parsed.runNumber === "number") runNumber = parsed.runNumber;
    if (parsed.mode === "wait" || parsed.mode === "queue") mode = parsed.mode;
  } catch { /* validation or transport errors still get pipeline metadata */ }
  return { presetId: tool.id, pipelineId: tool.pipelineId, pipelineName: tool.pipelineName, runId, runNumber, mode };
}

/**
 * Reasons over the prompt with the wired tools. Each turn either answers or asks to call tools;
 * their results go back to the model, up to `maxSteps` turns. The node fails only for problems the
 * model cannot fix — a bad tools array, an unreachable provider — while tool errors are reported
 * back to it as data.
 */
export async function agent({ node, inputs, llm, data, trace, clock }: NodeContext): Promise<Ports> {
  const prompt = (inputs.prompt ?? "").trim();
  if (prompt === "") throw new Error("Agent has nothing to work on — its prompt is empty.");
  const chosen = selectedTools(node.tools);
  const pipelineDefinitions = (node.pipelineTools ?? [])
    .map(id => data.pipelineTools?.[pipelineToolKey(id)])
    .filter((tool): tool is PipelineToolDefinition => tool !== undefined);
  const selectedStaticTools = chosen.length === 0 ? [] : openAiTools(node.tools, node.toolSettings);
  const selectedPipelineTools = pipelineDefinitions.map(tool => ({
    type: "function" as const,
    function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    "x-flowistry": {
      kind: tool.key,
      settings: resolveToolSettings({ settings: tool.settings }, node.toolSettings?.[tool.key]),
    },
  }));
  const rawTools = selectedStaticTools.length === 0 && selectedPipelineTools.length === 0
    ? undefined : JSON.stringify([...selectedStaticTools, ...selectedPipelineTools]);
  const parsedTools = readTools(rawTools, data.pipelineTools ?? {});
  const tools = parsedTools.tools;
  // An optional completion checklist is enforced by the loop: while any item is open, a
  // plain answer is treated as an attempted hand-off and the agent is told to keep working.
  const configured = (node.checklist ?? []).map(item => item.trim()).filter(item => item !== "");
  let checklist: AgentChecklistItem[] | undefined = configured.length === 0
    ? undefined
    : configured.map((text, index) => ({ id: `item-${index + 1}`, text, status: "pending" as const }));
  const syncChecklist = () => {
    if (checklist !== undefined) trace.checklist = checklist.map(item => ({ ...item }));
  };
  syncChecklist();
  // A written template has already been rendered into the inputs by the executor.
  const system = (inputs.systemPrompt ?? "").trim();
  const rawRoot = (node.rootDirectory ?? "").trim();
  const root = rawRoot === "" || rawRoot === "." || rawRoot === "./" ? undefined : rawRoot;
  if (root !== undefined && (root.includes("\0") || root.startsWith("/") || root.startsWith("\\")
    || root.split(/[\\/]/).includes(".."))) {
    throw new Error("Agent root directory must be a relative path inside the run workspace.");
  }
  const promptRoot = root === undefined ? "" : "\n\n# Root directory\n"
    + `All workspace tools are rooted at “${root}”. Use paths relative to that directory; commands run there `
    + "by default, and file, grep, command cwd and artifact paths are confined inside it.";
  const baseSystem = `${system !== "" ? system : DEFAULT_SYSTEM_PROMPT}${promptRoot}`;
  const systemContent = checklist === undefined
    ? baseSystem
    : `${baseSystem}\n\n# Completion checklist\n`
      + `You must complete every checklist item before giving your final answer. Track progress with the `
      + `${CHECKLIST_TOOL_NAME} tool: mark an item in_progress when you start it, and mark it done only with `
      + `concrete evidence (a file path, command, test output or specific observation). While any item is not `
      + `done, the run will reject your answer and ask you to continue.\n`
      + checklist.map(item => `- [ ] ${item.id}: ${item.text}`).join("\n");
  const structured = structuredOutput(node);
  const messages: ChatMessage[] = [
    { role: "system", content: structured ? `${systemContent}\n\n${structured.instructions}` : systemContent },
    { role: "user", content: prompt },
  ];
  const offeredTools = checklist === undefined ? tools : [...tools, CHECKLIST_TOOL];
  // Native strict schemas work alongside tools. Legacy JSON-object mode can suppress tool calls on
  // some providers, so with tools offered it is deferred to the final-answer correction call.
  const nativeSchema = structured !== undefined && structured.responseFormat !== "json";
  const options = {
    agentNodeId: node.id,
    providerId: node.providerId, model: node.model, temperature: node.temperature,
    timeoutMs: (node.timeoutSeconds ?? DEFAULT_STEP_TIMEOUT_SECONDS) * 1000,
  };
  const maxMessages = node.maxMessages ?? DEFAULT_AGENT_MESSAGE_LIMIT;
  const chat = (conversation: ChatMessage[], request: LlmChatOptions) => {
    if (conversation.length > maxMessages) {
      throw new Error("Agent conversation has " + conversation.length + " messages. Max messages is " + maxMessages + ".");
    }
    return llm.chat(conversation, request);
  };
  const configuredMaxSteps = node.maxSteps ?? DEFAULT_MAX_STEPS;
  // 0 ignores the step limit; the run can still be cancelled, timed out, or fail.
  const maxSteps = configuredMaxSteps === 0 ? Number.POSITIVE_INFINITY : configuredMaxSteps;
  let last = "";
  for (let step = 1; step <= maxSteps; step++) {
    let reply;
    try {
      reply = await chat(messages, {
        ...options, tools: offeredTools,
        ...(structured !== undefined && (offeredTools.length === 0 || nativeSchema)
          ? { responseFormat: structured.responseFormat } : {}),
      });
    } catch (err) {
      throw new Error(`Agent step ${step}: ${err instanceof Error ? err.message : "the model call failed."}`);
    }
    if (reply.usage) trace.usage = addTokenUsage(trace.usage, reply.usage);
    last = reply.text.trim();
    trace.turns = step;
    const assistantMessage: ChatMessage = {
      role: "assistant", content: reply.text,
      ...(reply.reasoningContent !== undefined ? { reasoning_content: reply.reasoningContent } : {}),
    };
    if (reply.toolCalls.length === 0) {
      if (checklist !== undefined) {
        const remaining = checklist.filter(item => item.status !== "done");
        if (remaining.length > 0) {
          messages.push(assistantMessage);
          messages.push({
            role: "user",
            content: `Checklist incomplete: ${checklist.length - remaining.length} of ${checklist.length} item(s) are done. `
              + `Remaining:\n${remaining.map(item => `- ${item.id}: ${item.text} (${item.status})`).join("\n")}\n`
              + `Do not give the final answer yet. Continue working and call ${CHECKLIST_TOOL_NAME} to mark each `
              + `item done with concrete evidence.`,
          });
          continue;
        }
      }
      if (!structured) return { text: last };
      // Keep the evidence from the tool loop, but never enter that loop again for a formatting retry.
      return structured.validate(last, async (previous, feedback) => {
        const correction = await chat([
          ...messages, { role: "assistant", content: previous }, { role: "user", content: feedback },
        ], { ...options, responseFormat: structured.responseFormat });
        if (correction.usage) trace.usage = addTokenUsage(trace.usage, correction.usage);
        trace.turns = (trace.turns ?? step) + 1;
        return correction.text;
      });
    }
    messages.push({
      ...assistantMessage,
      tool_calls: reply.toolCalls.map(request => ({
        id: request.id, type: "function" as const,
        function: { name: request.name, arguments: request.arguments },
      })),
    });
    for (const request of reply.toolCalls) {
      const began = performance.now();
      let result: string;
      if (checklist !== undefined && request.name === CHECKLIST_TOOL_NAME) {
        const updated = updateChecklist(request.arguments, checklist, step);
        checklist = updated.items;
        result = updated.result;
        syncChecklist();
      } else {
        result = await runToolCall(request, data, parsedTools.configs, clock, root);
      }
      const pipelineTool = pipelineDefinitions.find(tool => tool.name === request.name);
      const pipelineMeta = pipelineTool === undefined ? undefined : pipelineCallMeta(pipelineTool, result,
        parsedTools.configs.get(pipelineTool.key)?.mode === "queue" ? "queue" : "wait");
      if (pipelineTool !== undefined && pipelineMeta !== undefined) {
        const runText = pipelineMeta.runNumber !== null ? `run #${pipelineMeta.runNumber}` : "call failed";
        data.log?.(`Pipeline tool “${request.name}” → ${pipelineTool.pipelineName} · ${runText}${pipelineMeta.mode === "queue" ? " (queued)" : ""}`);
      }
      trace.tools = [...(trace.tools ?? []), {
        name: request.name, arguments: request.arguments, result,
        ms: Math.max(1, Math.round(performance.now() - began)), turn: step,
        ...(pipelineMeta !== undefined ? { pipeline: pipelineMeta } : {}),
      }];
      messages.push({ role: "tool", tool_call_id: request.id, content: result });
    }
  }
  const remaining = checklist?.filter(item => item.status !== "done") ?? [];
  const note = checklist !== undefined && remaining.length > 0
    ? `(Agent stopped after ${maxSteps} steps with ${remaining.length} checklist item(s) incomplete.)`
    : `(Agent stopped after ${maxSteps} steps.)`;
  if (structured) throw new Error(`${note} No final structured answer was produced.`);
  return { text: last === "" ? note : `${last}\n\n${note}` };
}
