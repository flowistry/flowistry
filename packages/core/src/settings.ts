import { z } from "zod";
import { providerTokenUsage, type TokenUsage } from "./token-usage.js";

/** Row key for the global LLM provider registry. */
export const LLM_SETTINGS_KEY = "llm";
export const MAX_LLM_PROVIDERS = 30;
export const OPENCODE_GO_BASE_URL = "https://opencode.ai/inference/go/openai/v1";

export const llmProviderKindSchema = z.enum(["openai-compatible", "opencode-go"]);
export type LlmProviderKind = z.infer<typeof llmProviderKindSchema>;

export const llmSettingsInputSchema = z.object({
  baseUrl: z.url(),
  models: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
  /** Omit or send empty to keep the stored key. */
  apiKey: z.string().trim().max(300).optional(),
});
export type LlmSettingsInput = z.infer<typeof llmSettingsInputSchema>;

const llmProviderBaseUrl = z.string().trim().pipe(z.url({ protocol: /^https?$/ })).refine(value => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password && !url.search && !url.hash;
}, "Use an HTTP(S) base URL without credentials, query parameters or a fragment.");

export const llmProviderInputSchema = z.object({
  kind: llmProviderKindSchema.optional(),
  name: z.string().trim().min(1).max(80),
  baseUrl: llmProviderBaseUrl,
  models: llmSettingsInputSchema.shape.models.refine(models => new Set(models).size === models.length, "Model names must be unique."),
  /** Blank or omitted keeps the existing key. Null clears it. */
  apiKey: llmSettingsInputSchema.shape.apiKey.nullable(),
});
export const updateLlmProviderSchema = llmProviderInputSchema.extend({ revision: z.number().int().positive() });
export type LlmProviderInput = z.input<typeof llmProviderInputSchema>;
export type UpdateLlmProviderInput = z.input<typeof updateLlmProviderSchema>;

export interface LlmProviderChoice {
  id: string;
  name: string;
  models: string[];
}

export interface LlmProviderCatalog {
  defaultProviderId: string | null;
  providers: LlmProviderChoice[];
}

export interface LlmProviderPreset extends LlmProviderChoice {
  kind: LlmProviderKind;
  baseUrl: string;
  revision: number;
  hasKey: boolean;
}

export interface LlmProviderSettings {
  defaultProviderId: string | null;
  providers: LlmProviderPreset[];
}

export interface LlmSettings {
  baseUrl: string;
  models: string[];
  hasKey: boolean;
  /** Last characters of the stored key, e.g. "…ab12"; null when unset. */
  keyHint: string | null;
}

/** Connection details resolved on the server for one model call. */
export interface LlmSecrets {
  baseUrl: string;
  models: string[];
  apiKey: string;
}

/** Provider response-format request: JSON object mode, or a strict native JSON Schema. */
export type LlmResponseFormat =
  | "json"
  | { type: "json_schema"; name: string; strict: boolean; schema: Record<string, unknown> };

/** Provider-neutral reasoning effort choices sent as OpenAI's `reasoning_effort`. */
export const reasoningEfforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ReasoningEffort = (typeof reasoningEfforts)[number];

/** Per-node selection and request options. Omitting providerId uses the default preset. */
export interface LlmCallOptions {
  providerId?: string | undefined;
  model?: string | undefined;
  systemPrompt?: string | undefined;
  temperature?: number | undefined;
  /** How much the model should reason before answering; omitted uses the provider's default. */
  reasoningEffort?: ReasoningEffort | undefined;
  /** How long to wait for the provider; a node sets this through `timeoutSeconds`. */
  timeoutMs?: number | undefined;
  /** Ask an OpenAI-compatible provider for JSON output (`response_format`). */
  responseFormat?: LlmResponseFormat | undefined;
}

function responseFormatPayload(format: LlmResponseFormat | undefined): Record<string, unknown> | undefined {
  if (format === undefined) return undefined;
  if (format === "json") return { type: "json_object" };
  return {
    type: "json_schema",
    json_schema: { name: format.name, strict: format.strict, schema: format.schema },
  };
}

/** A call that outlives this is aborted, so a hung provider cannot hold a run forever. */
export const DEFAULT_LLM_TIMEOUT_MS = 30_000;
export const MAX_LLM_TIMEOUT_SECONDS = 3_600;
export const DEFAULT_AGENT_MESSAGE_LIMIT = 200;
export const MIN_AGENT_MESSAGE_LIMIT = 2;

type ModelRequest = {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
};
export type ModelFetch = (url: string, options: ModelRequest) =>
  Promise<Pick<Response, "ok" | "status" | "text" | "json" | "headers">>;
type ProviderCallOptions = LlmCallOptions & {
  fetchImpl?: ModelFetch;
  preserveReasoning?: boolean;
};

/** One part of a multimodal chat message in the OpenAI-compatible shape providers accept. */
export type ChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

/** Plain text or a text+image parts array. */
export type ChatContent = string | ChatContentPart[];

/** One message in a chat exchange, in the shape providers accept. */
export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: ChatContent;
  /** Set on a `tool` message: which call it answers. */
  tool_call_id?: string;
  /** Set on an assistant message that asked to call tools. */
  tool_calls?: ChatToolCall[];
  /** Opaque continuation for providers that require reasoning alongside assistant tool calls. */
  reasoning_content?: string;
}

/** A tool call a provider asked for, echoed back on the next assistant turn. */
export interface ChatToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

/** One parsed tool call, as an agent needs it. */
export interface ChatToolCallRequest {
  id: string;
  name: string;
  arguments: string;
}

export interface CompletionReply {
  text: string;
  usage?: TokenUsage;
}

/** What a chat turn produced: text, tool calls, or both. */
export interface ChatReply extends CompletionReply {
  toolCalls: ChatToolCallRequest[];
  reasoningContent?: string;
}

/**
 * One OpenAI-compatible chat completion call over a full message list, optionally offering tools.
 * Shared by the server's connection test, the runtime's `llm` node (a single user turn) and the
 * `agent` node (a conversation with tool results in it).
 */
export async function chatMessages(
  cfg: LlmSecrets, messages: ChatMessage[], opts: ProviderCallOptions & { tools?: readonly unknown[] } = {}
): Promise<ChatReply> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_LLM_TIMEOUT_MS;
  const model = opts.model !== undefined && cfg.models.includes(opts.model) ? opts.model : cfg.models[0]!;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${cfg.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    const providerMessages = messages.map(({ reasoning_content, ...message }) =>
      opts.preserveReasoning && message.role === "assistant"
        ? { ...message, reasoning_content: reasoning_content ?? "" }
        : message);
    const request = (responseFormat: LlmResponseFormat | undefined): ModelRequest => {
      const payload = responseFormatPayload(responseFormat);
      return {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model,
          ...(opts.temperature !== undefined && { temperature: opts.temperature }),
          ...(opts.reasoningEffort !== undefined && { reasoning_effort: opts.reasoningEffort }),
          messages: providerMessages,
          ...(opts.tools !== undefined && opts.tools.length > 0 && { tools: opts.tools, tool_choice: "auto" }),
          ...(payload !== undefined && { response_format: payload }),
        }),
        signal: controller.signal,
      };
    };
    const readErrorDetails = async (response: Awaited<ReturnType<ModelFetch>>, limit: number) => {
      const body = await response.text().catch(() => "");
      return (cfg.apiKey === "" ? body : body.replaceAll(cfg.apiKey, "[redacted]")).slice(0, limit);
    };
    const requestModel = opts.fetchImpl ?? fetch;
    let res = await requestModel(url, request(opts.responseFormat));
    if (!res.ok && opts.responseFormat !== undefined && opts.responseFormat !== "json"
      && (res.status === 400 || res.status === 422)) {
      const detail = await readErrorDetails(res, 300);
      if (/response_format|json_schema|json schema|structured output|schema/i.test(detail)) {
        // Some OpenAI-compatible providers only implement json_object. Keep tool calling available
        // when tools are offered; otherwise fall back to JSON mode. Runtime validation still applies.
        const fallback = opts.tools !== undefined && opts.tools.length > 0 ? undefined : "json";
        res = await requestModel(url, request(fallback));
      } else {
        throw new Error(`LLM provider replied ${res.status}${detail === "" ? "" : `: ${detail.slice(0, 200)}`}`);
      }
    }
    if (!res.ok) {
      const detail = await readErrorDetails(res, 200);
      throw new Error(`LLM provider replied ${res.status}${detail === "" ? "" : `: ${detail}`}`);
    }
    const body = await res.json() as {
      usage?: unknown;
      choices?: { message?: { content?: string | null; reasoning_content?: unknown; tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[] } }[];
    };
    const message = body.choices?.[0]?.message;
    const text = typeof message?.content === "string" ? message.content : "";
    const toolCalls: ChatToolCallRequest[] = (message?.tool_calls ?? []).flatMap((call, index) =>
      typeof call.function?.name === "string"
        ? [{ id: call.id ?? `call_${index}`, name: call.function.name, arguments: call.function.arguments ?? "{}" }]
        : []);
    if (toolCalls.length === 0 && text.trim() === "") throw new Error("LLM provider returned no text.");
    const reasoning = message?.reasoning_content;
    return {
      text, toolCalls, usage: providerTokenUsage(body.usage),
      ...(opts.preserveReasoning && typeof reasoning === "string" ? { reasoningContent: reasoning } : {}),
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      const seconds = timeoutMs % 1000 === 0 ? timeoutMs / 1000 : Number((timeoutMs / 1000).toFixed(1));
      throw new Error(`LLM provider timed out after ${seconds}s.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** The default persona every call starts with when a node does not set one. */
export const DEFAULT_SYSTEM_PROMPT =
  "You are Flowistry, a step inside a software-production pipeline. Answer concisely.";

/**
 * One prompt in, one answer out: the single-turn wrapper around `chatMessages` that the `llm` node
 * and the settings test use. An unknown requested model falls back to the first configured one.
 */
export async function chatCompletionReply(
  cfg: LlmSecrets, prompt: ChatContent, opts: ProviderCallOptions = {}
): Promise<CompletionReply> {
  const system = opts.systemPrompt?.trim() !== "" && opts.systemPrompt !== undefined
    ? opts.systemPrompt : DEFAULT_SYSTEM_PROMPT;
  const reply = await chatMessages(cfg, [
    { role: "system", content: system },
    { role: "user", content: prompt },
  ], opts);
  return { text: reply.text, ...(reply.usage && { usage: reply.usage }) };
}

/** Text-only convenience for callers such as the settings connection test. */
export async function chatCompletion(cfg: LlmSecrets, prompt: string, opts: LlmCallOptions = {}): Promise<string> {
  return (await chatCompletionReply(cfg, prompt, opts)).text;
}
