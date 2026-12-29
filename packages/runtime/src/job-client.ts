import {
  apiBaseUrl,
  type ChatMessage, type ChatReply, type CompletionReply, type LlmCallOptions, type LlmResponseFormat, type MemoryBundle, type MemoryRequirement, type OpenAiTool, type ReasoningEffort,
  type RunSnapshot, type RunnerEvent, type RunnerFinishRequest, type RunnerFinishResponse,
  type RunnerHeartbeatRequest, type RunnerHeartbeatResponse, type RunnerMetricSample,
  type RunnerMergeBranch, type RunnerRepositoryDescriptor, type RunnerUpstreamPushRequest, type RunnerUpstreamPushResponse,
  type TicketComment, type ChildRun, type FieldDefinition, type ModelFetch,
} from "@flowistry/core";
import { modelFetch } from "@flowistry/core/model-fetch";
import type { BoardReader, LlmChatOptions, LlmClient, TicketChanges, TicketCreator, TicketDetails } from "./nodes/types.js";
import type { Cancellation } from "./cancellation.js";

export class JobApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "JobApiError";
  }
}

/** HTTP client bound to one run lease; replaces all direct Postgres and provider access in runners. */
export class JobClient {
  private readonly base: string;
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly modelFetchImpl: ModelFetch;
  private readonly serviceSignal: AbortSignal | undefined;

  constructor(options: {
    serverUrl: string; runId: string; leaseToken: string;
    fetchImpl?: typeof fetch; cancellation?: Cancellation | undefined;
  }) {
    this.base = `${apiBaseUrl(options.serverUrl)}/runners/jobs/${encodeURIComponent(options.runId)}`;
    this.token = options.leaseToken;
    this.fetchImpl = (options.fetchImpl ?? fetch).bind(globalThis);
    this.modelFetchImpl = options.fetchImpl === undefined ? modelFetch : this.fetchImpl;
    this.serviceSignal = options.cancellation?.signal;
  }

  private async request<T>(method: string, path: string, body?: unknown, useServiceSignal = false, request: ModelFetch = this.fetchImpl): Promise<T> {
    const headers: Record<string, string> = {
      accept: "application/json",
      authorization: `Bearer ${this.token}`,
    };
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await request(`${this.base}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(useServiceSignal && this.serviceSignal !== undefined ? { signal: this.serviceSignal } : {}),
    });
    const text = await res.text();
    if (!res.ok) {
      let message = text.trim();
      try {
        const parsed = JSON.parse(text) as { error?: unknown };
        if (typeof parsed.error === "string") message = parsed.error;
      } catch { /* non-JSON error body */ }
      throw new JobApiError(res.status, message || `Request failed (${res.status})`);
    }
    return (text === "" ? undefined : JSON.parse(text)) as T;
  }

  review(operation: import("@flowistry/core").ReviewOperation, inputs: Record<string, string>): Promise<Record<string, string>> {
    return this.request("POST", "/reviews", { operation, inputs }, true);
  }

  getSnapshot(): Promise<RunSnapshot> {
    return this.request<RunSnapshot>("GET", "/snapshot");
  }

  getRepository(repository?: string, sourceBranch?: string): Promise<RunnerRepositoryDescriptor> {
    const params = new URLSearchParams();
    if (repository?.trim()) params.set("repository", repository.trim());
    if (sourceBranch?.trim()) params.set("sourceBranch", sourceBranch.trim());
    const query = params.size ? `?${params}` : "";
    return this.request<RunnerRepositoryDescriptor>("GET", `/repository${query}`, undefined, true);
  }

  /** Lease-scoped Git remote URL for a project repository's local mirror. */
  gitRepositoryUrl(repositoryId: string): string {
    return `${this.base}/git/${encodeURIComponent(repositoryId)}`;
  }

  /** Temporary Git config env that authenticates smart-HTTP requests with the lease token. */
  gitAuthEnv(): Record<string, string> {
    return {
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "http.extraHeader",
      GIT_CONFIG_VALUE_0: `Authorization: Bearer ${this.token}`,
    };
  }

  refreshMergeBranches(repositoryId: string): Promise<RunnerMergeBranch[]> {
    return this.request("POST", `/repositories/${encodeURIComponent(repositoryId)}/merge-refresh`, {}, true);
  }

  pushUpstream(repositoryId: string, input: RunnerUpstreamPushRequest): Promise<RunnerUpstreamPushResponse> {
    return this.request<RunnerUpstreamPushResponse>(
      "POST", `/repositories/${encodeURIComponent(repositoryId)}/push-upstream`, input,
    );
  }

  heartbeat(body: RunnerHeartbeatRequest): Promise<RunnerHeartbeatResponse> {
    return this.request<RunnerHeartbeatResponse>("POST", "/heartbeat", body);
  }

  postEvents(events: readonly RunnerEvent[]): Promise<{ ok: true; applied: number; lastSeq: number }> {
    return this.request("POST", "/events", { events });
  }

  postMetrics(samples: readonly RunnerMetricSample[]): Promise<{ ok: true; accepted: number }> {
    return this.request("POST", "/metrics", { samples });
  }

  uploadArtifact(input: { kind: string; name: string; contentType: string; data: string; checksum?: string }): Promise<{ id: string; bytes: number; checksum: string; createdAt: string }> {
    return this.request("POST", "/artifacts", input);
  }

  finish(body: RunnerFinishRequest): Promise<RunnerFinishResponse> {
    return this.request<RunnerFinishResponse>("POST", "/finish", body);
  }

  handoff<T>(ticketId: string, action: string, input?: unknown): Promise<T> {
    return this.request("POST", `/tickets/${encodeURIComponent(ticketId)}/handoff`, { action, input }, true);
  }

  readFieldDefinitions(ticketId?: string): Promise<FieldDefinition[]> {
    const query = ticketId === undefined ? "" : `?ticket=${encodeURIComponent(ticketId)}`;
    return this.request("GET", `/field-definitions${query}`, undefined, true);
  }

  startChildren(targets: string[], values: Record<string, string>, wait: boolean, inputNodeId?: string, allowDisabled?: boolean): Promise<ChildRun[]> {
    return this.request("POST", "/children", {
      targets, values, wait,
      ...(inputNodeId !== undefined ? { inputNodeId } : {}),
      ...(allowDisabled === true ? { allowDisabled: true } : {}),
    }, true);
  }

  childResults(ids: string[]): Promise<ChildRun[]> {
    return this.request("POST", "/children/status", ids, true);
  }

  readTicket(ref: string): Promise<TicketDetails> {
    return this.request("GET", `/tickets/${encodeURIComponent(ref)}`, undefined, true);
  }

  editTicket(changes: TicketChanges): Promise<{ number: number }> {
    return this.request("POST", "/tickets/edit", changes, true);
  }

  createTicket: TicketCreator = input => this.request("POST", "/tickets", input, true);

  readTicketComments(ref: string): Promise<TicketComment[]> {
    return this.request("GET", `/tickets/${encodeURIComponent(ref)}/comments`, undefined, true);
  }

  addTicketComment(input: { ticketId: string; body: string }): Promise<TicketComment> {
    return this.request("POST", "/tickets/comments", input, true);
  }

  readBoard(kind: "board.types" | "board.columns", boardId?: string): Promise<{ id: string; name: string }[]> {
    const ref = (boardId ?? "").trim() || "default";
    const query = kind === "board.types" ? "types" : "columns";
    return this.request("GET", `/boards/${encodeURIComponent(ref)}/vocabulary?kind=${query}`, undefined, true);
  }

  readMemory(requirements: readonly MemoryRequirement[]): Promise<MemoryBundle> {
    return this.request<MemoryBundle>("POST", "/memory", { requirements }, true);
  }

  llmComplete(body: {
    prompt: string; llmNodeId?: string; providerId?: string; model?: string; systemPrompt?: string; temperature?: number;
    reasoningEffort?: ReasoningEffort; timeoutMs?: number;
    responseFormat?: LlmResponseFormat;
    conversationId?: string;
  }): Promise<CompletionReply> {
    return this.request("POST", "/llm/complete", body, true, this.modelFetchImpl);
  }

  llmChat(body: {
    messages: ChatMessage[]; tools?: readonly OpenAiTool[]; providerId?: string; model?: string; temperature?: number;
    reasoningEffort?: ReasoningEffort; timeoutMs?: number;
    agentNodeId?: string;
    responseFormat?: LlmResponseFormat;
    conversationId?: string;
  }): Promise<ChatReply> {
    return this.request("POST", "/llm/chat", body, true, this.modelFetchImpl);
  }
}

/** LlmClient implementation that proxies model calls through the Flowistry server. */
export function createRemoteLlmClient(
  client: JobClient, cancellation: Cancellation, currentConversation?: () => string | undefined,
): LlmClient {
  return {
    async complete(prompt: string, opts: LlmCallOptions & { llmNodeId?: string }): Promise<CompletionReply> {
      cancellation.throwIfCancelled();
      const conversationId = currentConversation?.();
      const reply = await client.llmComplete({
        prompt,
        ...(opts.llmNodeId !== undefined ? { llmNodeId: opts.llmNodeId } : {}),
        ...(opts.providerId !== undefined ? { providerId: opts.providerId } : {}),
        ...(conversationId !== undefined ? { conversationId } : {}),
        ...(opts.model !== undefined ? { model: opts.model } : {}),
        ...(opts.systemPrompt !== undefined ? { systemPrompt: opts.systemPrompt } : {}),
        ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
        ...(opts.reasoningEffort !== undefined ? { reasoningEffort: opts.reasoningEffort } : {}),
        ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
        ...(opts.responseFormat !== undefined ? { responseFormat: opts.responseFormat } : {}),
      });
      cancellation.throwIfCancelled();
      return reply;
    },
    async chat(messages: ChatMessage[], opts: LlmChatOptions): Promise<ChatReply> {
      cancellation.throwIfCancelled();
      const conversationId = currentConversation?.();
      const reply = await client.llmChat({
        messages,
        ...(opts.agentNodeId !== undefined ? { agentNodeId: opts.agentNodeId } : {}),
        ...(opts.providerId !== undefined ? { providerId: opts.providerId } : {}),
        ...(conversationId !== undefined ? { conversationId } : {}),
        ...(opts.tools !== undefined ? { tools: opts.tools } : {}),
        ...(opts.responseFormat !== undefined ? { responseFormat: opts.responseFormat } : {}),
        ...(opts.model !== undefined ? { model: opts.model } : {}),
        ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
        ...(opts.reasoningEffort !== undefined ? { reasoningEffort: opts.reasoningEffort } : {}),
        ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
      });
      cancellation.throwIfCancelled();
      return reply;
    },
  };
}

/** RunData board reader backed by job-scoped server endpoints. */
export function createRemoteBoardReader(client: JobClient): BoardReader {
  return (kind, boardId) => client.readBoard(kind, boardId);
}
