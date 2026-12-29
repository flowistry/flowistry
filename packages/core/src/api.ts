import type { ActionLaunch, AvailableAction, SavedAction, TicketAction } from "./actions.js";
import { z } from "zod";
import type { ApprovalDecision, TicketApproval } from "./approvals.js";
import type {
  createPipelineFolderSchema, createPipelineSchema, editPipelineSchema, Pipeline, PipelineFolder, PipelineRun,
  ModelHttpRequest, PipelineRunDetail, PipelineSummary, ProjectFile, RunLogEntry, startRunSchema, TicketRun, TicketRunSummary,
  updatePipelineFolderSchema,
} from "./pipelines.js";
import type { PipelineToolDefinition } from "./pipeline-tools.js";
import type { createPromptTemplateSchema, editPromptTemplateSchema, PromptTemplate } from "./dynamic.js";
import type {
  LlmProviderCatalog, LlmProviderInput, LlmProviderSettings, LlmSettings, LlmSettingsInput, UpdateLlmProviderInput,
} from "./settings.js";
import type {
  CreateSecretRequest,
  RotateSecretRequest,
  Secret,
  SecretVersion,
  UpdateSecretRequest,
} from "./secrets.js";
import type {
  CreateRepositoryRequest,
  DiscoverRepositoryBranchesRequest,
  RemoteBranchesResponse,
  Repository,
  RepositoryFileResponse,
  RepositorySearchMode,
  RepositorySearchResponse,
  RepositorySyncResponse,
  RepositoryTreeResponse,
  SetRepositoryBranchesRequest,
  UpdateRepositoryRequest,
} from "./repositories.js";
import type { CreateMemoryEntry, EditMemoryEntry, MemoryEntry } from "./memory.js";
import type { Board, createBoardSchema, createTicketSchema, editBoardSchema, editTicketSchema, LockedTicket, TicketComment, TicketStatus, TicketStatusColor, TicketStatusIcon, TicketType } from "./tickets.js";
import type {
  ApiToken,
  AuthContext,
  CreateApiTokenRequest,
  CreateRoleRequest,
  CreateUserRequest,
  CreatedApiToken,
  LoginRequest,
  LoginResponse,
  Role,
  UpdateRoleRequest,
  UpdateUserRequest,
  UserListResponse,
} from "./auth.js";
import type { CreateTaskRequest, Task, TaskListResponse } from "./entities.js";
import type {
  AgentPool, AgentManagerInfo, CreateAgentPoolRequest, CreatedAgentPoolEnrollment, UpdateAgentPoolRequest,
} from "./agents.js";
import type { RunArtifactSummary, RunSnapshot } from "./runner.js";
import type {
  CreateOrganizationRequest,
  CreateProductRequest,
  CreateProjectRequest,
  Organization,
  OrganizationListResponse,
  Product,
  ProductListResponse,
  Project,
  ProjectListResponse,
  UpdateOrganizationRequest,
  UpdateProductRequest,
  UpdateProjectRequest,
} from "./orgs.js";

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  uptime: z.number(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/** Fetch's credential mode, declared here so core stays lib-agnostic. */
export type RequestCredentials = "omit" | "same-origin" | "include";

export class FlowistryApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`API ${status}: ${body}`);
    this.name = "FlowistryApiError";
  }
}

export interface FlowistryClientOptions {
  /** Base URL of the sync server, e.g. "http://localhost:8080" or "/api" behind a proxy. */
  baseUrl: string;
  token?: string;
  fetchImpl?: typeof fetch;
  /** Cookie handling for browser clients; defaults to fetch's same-origin behavior. */
  credentials?: RequestCredentials;
}

/** Join a server root URL with the API prefix, e.g. "http://localhost:8080" → "…/api". */
export function apiBaseUrl(serverUrl: string): string {
  const trimmed = serverUrl.replace(/\/$/, "");
  return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
}

/**
 * Minimal typed API client shared by web, cli and runtime.
 * Grows with the API surface (M1: auth, full CRUD, SSE subscription).
 */
export class FlowistryClient {
  private readonly baseUrl: string;
  private readonly token: string | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly credentials: RequestCredentials | undefined;

  constructor(options: FlowistryClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.token = options.token;
    // Bind: browsers require `fetch` to run with the global object as `this`,
    // which a plain `this.fetchImpl(...)` call would break.
    this.fetchImpl = (options.fetchImpl ?? fetch).bind(globalThis);
    this.credentials = options.credentials;
  }

  reviews(org: string, project: string) {
    const base = `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/reviews`;
    const path = (id: string) => base + "/" + encodeURIComponent(id);
    return {
      list: (ticketId?: string) => this.request<import("./reviews.js").CodeReview[]>("GET", base + (ticketId ? "?ticketId=" + encodeURIComponent(ticketId) : "")),
      get: (id: string) => this.request<import("./reviews.js").ReviewDetail>("GET", path(id)),
      branches: (ticketId: string) => this.request<import("./reviews.js").TicketBranch[]>("GET", base + "/branches?ticketId=" + encodeURIComponent(ticketId)),
      checkout: (ticketId: string, repository: string, target?: string) => this.request<import("./reviews.js").TicketBranch>("POST", base + "/branches", { ticketId, repository, target }),
      setup: (repositoryId: string, target: string, replace?: Pick<PipelineSummary, "id" | "revision">[]) => this.request<{ boardId: string; folderId: string }>("POST", base + "/setup", { repositoryId, target, replace }),
      branchDiff: (branch: import("./reviews.js").TicketBranch) => this.request<import("./reviews.js").ReviewDiff>("GET", base + "/branches/" + branch.id + "/diff?ticketId=" + branch.ticketId),
      diff: (id: string, revision: number, previous = false) => this.request<import("./reviews.js").ReviewDiff>("GET", path(id) + "/diff?revision=" + revision + (previous ? "&previous=1" : "")),
      create: (input: import("./reviews.js").OpenReview) => this.request<import("./reviews.js").CodeReview>("POST", base, input),
      decide: (id: string, input: import("./reviews.js").ReviewDecision) => this.request<import("./reviews.js").CodeReview>("POST", path(id) + "/decisions", input),
    };
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.token !== undefined) headers.authorization = `Bearer ${this.token}`;

    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers,
      ...(this.credentials !== undefined ? { credentials: this.credentials } : {}),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!res.ok) {
      throw new FlowistryApiError(res.status, await res.text());
    }
    return (await res.json()) as T;
  }

  health(): Promise<HealthResponse> {
    return this.request("GET", "/health");
  }

  listTasks(): Promise<TaskListResponse> {
    return this.request("GET", "/tasks");
  }

  createTask(input: CreateTaskRequest): Promise<Task> {
    return this.request("POST", "/tasks", input);
  }

  getTask(id: string): Promise<Task> {
    return this.request("GET", `/tasks/${encodeURIComponent(id)}`);
  }

  // ---------- Auth ----------

  login(input: LoginRequest): Promise<LoginResponse> {
    return this.request("POST", "/auth/login", input);
  }

  logout(): Promise<{ status: "ok" }> {
    return this.request("POST", "/auth/logout");
  }

  me(): Promise<AuthContext> {
    return this.request("GET", "/auth/me");
  }

  // ---------- Users ----------

  listUsers(): Promise<UserListResponse> {
    return this.request("GET", "/users");
  }

  createUser(input: CreateUserRequest): Promise<AuthContext["user"]> {
    return this.request("POST", "/users", input);
  }

  updateUser(id: string, input: UpdateUserRequest): Promise<AuthContext["user"]> {
    return this.request("PATCH", `/users/${encodeURIComponent(id)}`, input);
  }

  setUserPassword(id: string, password: string): Promise<{ status: "ok" }> {
    return this.request("POST", `/users/${encodeURIComponent(id)}/password`, { password });
  }

  // ---------- Roles ----------

  listRoles(): Promise<Role[]> {
    return this.request("GET", "/roles");
  }

  createRole(input: CreateRoleRequest): Promise<Role> {
    return this.request("POST", "/roles", input);
  }

  updateRole(id: string, input: UpdateRoleRequest): Promise<Role> {
    return this.request("PATCH", `/roles/${encodeURIComponent(id)}`, input);
  }

  deleteRole(id: string): Promise<{ status: "ok" }> {
    return this.request("DELETE", `/roles/${encodeURIComponent(id)}`);
  }

  // ---------- API tokens ----------

  listTokens(): Promise<ApiToken[]> {
    return this.request("GET", "/tokens");
  }

  createToken(input: CreateApiTokenRequest): Promise<CreatedApiToken> {
    return this.request("POST", "/tokens", input);
  }

  revokeToken(id: string): Promise<{ status: "ok" }> {
    return this.request("DELETE", `/tokens/${encodeURIComponent(id)}`);
  }

  // ---------- Organizations ----------

  listOrgs(): Promise<OrganizationListResponse> {
    return this.request("GET", "/orgs");
  }

  createOrg(input: CreateOrganizationRequest): Promise<Organization> {
    return this.request("POST", "/orgs", input);
  }

  /** `org` accepts the slug or the id. */
  getOrg(org: string): Promise<Organization> {
    return this.request("GET", `/orgs/${encodeURIComponent(org)}`);
  }

  updateOrg(org: string, input: UpdateOrganizationRequest): Promise<Organization> {
    return this.request("PATCH", `/orgs/${encodeURIComponent(org)}`, input);
  }

  /** Fails with 409 while the organization still has projects. */
  deleteOrg(org: string): Promise<{ status: "ok" }> {
    return this.request("DELETE", `/orgs/${encodeURIComponent(org)}`);
  }

  // ---------- Products ----------

  /**
   * Products group the projects that make up one thing being built (`frontend`, `backend`).
   * Project slugs are scoped to their product, so the same name can exist in two products.
   */
  products(org: string) {
    const base = `/orgs/${encodeURIComponent(org)}/products`;
    const path = (product: string) => `${base}/${encodeURIComponent(product)}`;
    return {
      list: () => this.request<ProductListResponse>("GET", base),
      create: (input: CreateProductRequest) => this.request<Product>("POST", base, input),
      update: (product: string, input: UpdateProductRequest) => this.request<Product>("PATCH", path(product), input),
      remove: (product: string) => this.request<{ status: "ok" }>("DELETE", path(product), {}),
      projects: (product: string) => this.request<ProjectListResponse>("GET", `${path(product)}/projects`),
      createProject: (product: string, input: CreateProjectRequest) =>
        this.request<Project>("POST", `${path(product)}/projects`, input),
      getProject: (product: string, project: string) =>
        this.request<Project>("GET", `${path(product)}/projects/${encodeURIComponent(project)}`),
    };
  }

  // ---------- Projects ----------

  /** All projects visible to the caller, or only those of `org` (slug or id). */
  listProjects(org?: string): Promise<ProjectListResponse> {
    return org === undefined
      ? this.request("GET", "/projects")
      : this.request("GET", `/orgs/${encodeURIComponent(org)}/projects`);
  }

  createProject(org: string, input: CreateProjectRequest): Promise<Project> {
    return this.request("POST", `/orgs/${encodeURIComponent(org)}/projects`, input);
  }

  /** By id, or by slug when that slug is unique in the organization. */
  getProject(org: string, project: string): Promise<Project> {
    return this.request("GET", `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}`);
  }

  updateProject(org: string, project: string, input: UpdateProjectRequest): Promise<Project> {
    return this.request("PATCH", `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}`, input);
  }

  deleteProject(org: string, project: string): Promise<{ status: "ok" }> {
    return this.request("DELETE", `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}`, {});
  }

  /** All pipeline operations are addressed through their owning project. */
  pipelines(org: string, project: string) {
    const base = `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/pipelines`;
    const foldersBase = `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/pipeline-folders`;
    const path = (id: string) => `${base}/${encodeURIComponent(id)}`;
    const folderPath = (id: string) => `${foldersBase}/${encodeURIComponent(id)}`;
    return {
      list: () => this.request<PipelineSummary[]>("GET", base),
      create: (name: string, options?: Omit<z.infer<typeof createPipelineSchema>, "name">) =>
        this.request<Pipeline>("POST", base, { ...options, name }),
      get: (id: string) => this.request<Pipeline>("GET", path(id)),
      update: (id: string, input: z.infer<typeof editPipelineSchema>) => this.request<Pipeline>("PATCH", path(id), input),
      remove: (id: string, revision: number) => this.request<{ status: "ok" }>("DELETE", path(id), { revision }),
      move: (id: string, folderId: string | null) =>
        this.request<{ status: "ok" }>("PUT", `${path(id)}/folder`, { folderId }),
      position: (id: string, input: { folderId: string | null; beforeId?: string | null; afterId?: string | null }) =>
        this.request<{ status: "ok" }>("PUT", `${path(id)}/position`, input),
      favorite: (id: string, favorite: boolean) =>
        this.request<{ status: "ok" }>("POST", `${path(id)}/favorite`, { favorite }),
      folders: () => this.request<PipelineFolder[]>("GET", foldersBase),
      createFolder: (input: z.infer<typeof createPipelineFolderSchema>) =>
        this.request<PipelineFolder>("POST", foldersBase, input),
      updateFolder: (id: string, input: z.infer<typeof updatePipelineFolderSchema>) =>
        this.request<PipelineFolder>("PATCH", folderPath(id), input),
      removeFolder: (id: string) => this.request<{ status: "ok" }>("DELETE", folderPath(id), {}),
      run: (id: string, input: z.infer<typeof startRunSchema>) => this.request<{ id: string }>("POST", `${path(id)}/runs`, input),
      runs: (id: string) => this.request<PipelineRun[]>("GET", `${path(id)}/runs`),
      runDetail: (id: string, runId: string) => this.request<PipelineRunDetail>("GET", `${path(id)}/runs/${encodeURIComponent(runId)}`),
      modelRequests: (id: string, runId: string, nodeId: string) => this.request<ModelHttpRequest[]>("GET",
        `${path(id)}/runs/${encodeURIComponent(runId)}/model-requests?nodeId=${encodeURIComponent(nodeId)}`),
      modelRequestBody: (id: string, runId: string, requestId: string) => this.request<{ body: string; responseBody: string | null }>("GET",
        `${path(id)}/runs/${encodeURIComponent(runId)}/model-requests/${encodeURIComponent(requestId)}`),
      cancelRun: (id: string, runId: string) =>
        this.request<{ status: PipelineRun["status"]; cancelRequested: boolean }>("POST", `${path(id)}/runs/${encodeURIComponent(runId)}/cancel`, {}),
    };
  }

  /** Pipeline tool presets exposed to Agent nodes in this project. */
  pipelineTools(org: string, project: string) {
    const base = `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/pipeline-tools`;
    return {
      list: () => this.request<PipelineToolDefinition[]>("GET", base),
    };
  }

  /** Recent run logs across every pipeline in the project (newest first). */
  runLogs(org: string, project: string) {
    const base = `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/run-logs`;
    return {
      list: () => this.request<RunLogEntry[]>("GET", base),
    };
  }

  /** Boards: a project can have several, each with its own statuses, types and tickets. */
  boards(org: string, project: string) {
    const base = `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/boards`;
    const path = (id: string) => `${base}/${encodeURIComponent(id)}`;
    return {
      actionKeys: () => this.request<{ boardId: string; name: string; key: string }[]>("GET", `${base}/action-keys`),
      actions: (id: string) => this.request<SavedAction[]>("GET", `${path(id)}/actions`),
      saveAction: (id: string, action: TicketAction, revision?: string) =>
        this.request<SavedAction>("PUT", `${path(id)}/actions`, { action, revision }),
      removeAction: (id: string, action: SavedAction) =>
        this.request<{ status: "ok" }>("DELETE", `${path(id)}/actions/${action.id}`, { revision: action.revision }),
      list: () => this.request<Board[]>("GET", base),
      create: (input: z.infer<typeof createBoardSchema>) => this.request<Board>("POST", base, input),
      update: (id: string, input: z.infer<typeof editBoardSchema>) => this.request<Board>("PATCH", path(id), input),
      remove: (id: string) => this.request<{ status: "ok" }>("DELETE", path(id), {}),
    };
  }

  /** Board operations, scoped to their owning project and (optionally) one board. */
  tickets(org: string, project: string) {
    const base = `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/tickets`;
    const path = (number: number) => `${base}/${number}`;
    const query = (boardId?: string) => boardId === undefined ? "" : `?boardId=${encodeURIComponent(boardId)}`;
    return {
      actions: (number: number) => this.request<AvailableAction[]>("GET", `${path(number)}/actions`),
      setAction: (number: number, action: TicketAction) =>
        this.request<{ ticketId: string; key: string; actionId: string }>("PUT", `${path(number)}/actions`, action),
      removeAction: (number: number, key: string) =>
        this.request<{ ticketId: string; key: string; removed: boolean }>("DELETE", `${path(number)}/actions/${encodeURIComponent(key)}`, {}),
      launchAction: (number: number, id: string, input: ActionLaunch) =>
        this.request<{ id: string; pipelineId: string }>("POST", `${path(number)}/actions/${id}/runs`, input),
      fieldSettings: () => this.request<FieldSettings>("GET", `${base}/field-settings`),
      fieldUsage: () => this.request<FieldUsage>("GET", `${base}/field-settings/usage`),
      saveFieldSettings: (input: FieldSettingsSave) => this.request<FieldSettings>("PUT", `${base}/field-settings`, input),
      setFields: (number: number, input: FieldPatch) => this.request<FieldSnapshot>("PATCH", `${path(number)}/fields`, input),
      artifacts: (number: number) => this.request<TicketArtifact[]>("GET", `${path(number)}/artifacts`),
      uploadArtifact: (number: number, input: ArtifactUpload) => this.request<TicketArtifact>("POST", `${path(number)}/artifacts`, input),
      removeArtifact: (number: number, id: string) =>
        this.request<{ status: "ok" }>("DELETE", `${path(number)}/artifacts/${encodeURIComponent(id)}`, {}),
      statuses: (boardId?: string) => this.request<TicketStatus[]>("GET", `${base}/statuses${query(boardId)}`),
      createStatus: (input: { name: string; icon?: TicketStatusIcon; color?: TicketStatusColor }, boardId?: string) =>
        this.request<TicketStatus>("POST", `${base}/statuses${query(boardId)}`, input),
      updateStatus: (id: string, input: { name?: string; icon?: TicketStatusIcon; color?: TicketStatusColor; sortOrder?: number }) =>
        this.request<TicketStatus>("PATCH", `${base}/statuses/${encodeURIComponent(id)}`, input),
      removeStatus: (id: string) => this.request<{ status: "ok" }>("DELETE", `${base}/statuses/${encodeURIComponent(id)}`, {}),
      types: (boardId?: string) => this.request<TicketType[]>("GET", `${base}/types${query(boardId)}`),
      createType: (input: { name: string; icon?: TicketStatusIcon; color?: TicketStatusColor }, boardId?: string) =>
        this.request<TicketType>("POST", `${base}/types${query(boardId)}`, input),
      updateType: (id: string, input: { name?: string; icon?: TicketStatusIcon; color?: TicketStatusColor; sortOrder?: number }) =>
        this.request<TicketType>("PATCH", `${base}/types/${encodeURIComponent(id)}`, input),
      removeType: (id: string) => this.request<{ status: "ok" }>("DELETE", `${base}/types/${encodeURIComponent(id)}`, {}),
      list: (boardId?: string) => this.request<LockedTicket[]>("GET", `${base}${query(boardId)}`),
      get: (number: number) => this.request<LockedTicket>("GET", path(number)),
      /** Runs this ticket belongs to, newest first: its own triggers plus manual runs naming it. */
      runs: (number: number) => this.request<TicketRun[]>("GET", `${path(number)}/runs`),
      runSummary: (number: number) => this.request<TicketRunSummary>("GET", `${path(number)}/runs?includeUsage=true`),
      approvals: (number: number) => this.request<TicketApproval[]>("GET", `${path(number)}/approvals`),
      decideApproval: (number: number, id: string, decision: ApprovalDecision) =>
        this.request<TicketApproval>("POST", `${path(number)}/approvals/${encodeURIComponent(id)}/decisions`, decision),
      comments: (number: number) => this.request<TicketComment[]>("GET", `${path(number)}/comments`),
      addComment: (number: number, body: string) =>
        this.request<TicketComment>("POST", `${path(number)}/comments`, { body }),
      updateComment: (number: number, commentId: string, body: string) =>
        this.request<TicketComment>("PATCH", `${path(number)}/comments/${encodeURIComponent(commentId)}`, { body }),
      removeComment: (number: number, commentId: string) =>
        this.request<{ status: "ok" }>("DELETE", `${path(number)}/comments/${encodeURIComponent(commentId)}`, {}),
      create: (input: z.infer<typeof createTicketSchema>) => this.request<LockedTicket>("POST", base, input),
      update: (number: number, input: z.infer<typeof editTicketSchema>) => this.request<LockedTicket>("PATCH", path(number), input),
      remove: (number: number) => this.request<{ status: "ok" }>("DELETE", path(number), {}),
    };
  }

  /**
   * The project's template library: reusable `{{ … }}` text a node popup copies into a field.
   * Project-scoped like the board vocabulary, since a prompt is written in that project's terms.
   */
  templates(org: string, project: string) {
    const base = `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/templates`;
    const path = (id: string) => `${base}/${encodeURIComponent(id)}`;
    return {
      list: () => this.request<PromptTemplate[]>("GET", base),
      create: (input: z.infer<typeof createPromptTemplateSchema>) => this.request<PromptTemplate>("POST", base, input),
      update: (id: string, input: z.infer<typeof editPromptTemplateSchema>) => this.request<PromptTemplate>("PATCH", path(id), input),
      remove: (id: string) => this.request<{ status: "ok" }>("DELETE", path(id), {}),
    };
  }

  /**
   * The project's memory: typed facts and sectioned pages a pipeline can ask for by key, each with
   * its provenance and a date it was last confirmed.
   */
  memory(org: string, project: string) {
    const base = `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/memory`;
    const path = (id: string) => `${base}/${encodeURIComponent(id)}`;
    return {
      list: () => this.request<MemoryEntry[]>("GET", base),
      create: (input: CreateMemoryEntry) => this.request<MemoryEntry>("POST", base, input),
      update: (id: string, input: EditMemoryEntry) => this.request<MemoryEntry>("PATCH", path(id), input),
      remove: (id: string) => this.request<{ status: "ok" }>("DELETE", path(id), {}),
    };
  }

  /** Uploads that feed pipeline runs; images travel as base64 JSON. */
  files(org: string, project: string) {
    const base = `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/files`;
    return {
      upload: (input: { name: string; contentType: string; data: string }) => this.request<ProjectFile>("POST", base, input),
      /** Remove a project image once no Markdown content references it anymore. */
      remove: (id: string) => this.request<{ status: "ok"; deleted?: boolean }>("DELETE", `${base}/${encodeURIComponent(id)}`),
    };
  }

  /** Turns a server-returned file path into one this client's origin can load in `<img src>`. */
  fileUrl(url: string): string {
    return url.startsWith("/api") ? `${this.baseUrl}${url.slice("/api".length)}` : url;
  }

  /** Agent Pools and registered Agent Managers (enrollment token management is admin-only). */
  agentPools() {
    const base = "/agent-pools";
    const path = (id: string) => `${base}/${encodeURIComponent(id)}`;
    return {
      list: () => this.request<{ items: AgentPool[] }>("GET", base),
      create: (input: CreateAgentPoolRequest) => this.request<CreatedAgentPoolEnrollment>("POST", base, input),
      update: (id: string, input: UpdateAgentPoolRequest) => this.request<AgentPool>("PATCH", path(id), input),
      remove: (id: string) => this.request<{ status: "ok" }>("DELETE", path(id), {}),
      rotateEnrollmentToken: (id: string) =>
        this.request<CreatedAgentPoolEnrollment>("POST", `${path(id)}/enrollment-token`, {}),
      managers: () => this.request<{ items: AgentManagerInfo[] }>("GET", `${base}/managers`),
      drainManager: (id: string, draining: boolean) =>
        this.request<AgentManagerInfo>("POST", `/agent-managers/${encodeURIComponent(id)}/drain`, { draining }),
      revokeManager: (id: string) =>
        this.request<AgentManagerInfo>("POST", `/agent-managers/${encodeURIComponent(id)}/revoke`, {}),
      removeManager: (id: string) =>
        this.request<{ status: "ok" }>("DELETE", `/agent-managers/${encodeURIComponent(id)}`, {}),
    };
  }

  /** Assign the project to an Agent Pool; null disables dispatch until one is chosen. */
  setProjectAgentPool(org: string, project: string, agentPoolId: string | null): Promise<Project> {
    return this.request("PUT", `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/agent-pool`, { agentPoolId });
  }

  /** Names and models available to node editors. */
  getLlmProviderCatalog(): Promise<LlmProviderCatalog> {
    return this.request("GET", "/llm/providers");
  }

  /** Instance-wide settings and LLM provider presets. */
  settings() {
    const providers = "/settings/llm/providers";
    const preset = (id: string) => providers + "/" + encodeURIComponent(id);
    return {
      listLlmProviders: () => this.request<LlmProviderSettings>("GET", providers),
      createLlmProvider: (input: LlmProviderInput) => this.request<LlmProviderSettings>("POST", providers, input),
      updateLlmProvider: (id: string, input: UpdateLlmProviderInput) =>
        this.request<LlmProviderSettings>("PATCH", preset(id), input),
      deleteLlmProvider: (id: string, revision: number) =>
        this.request<LlmProviderSettings>("DELETE", preset(id), { revision }),
      setDefaultLlmProvider: (id: string) => this.request<LlmProviderSettings>("POST", preset(id) + "/default", {}),
      testLlmProvider: (id: string) => this.request<{ reply: string }>("POST", preset(id) + "/test", {}),
      getLlm: () => this.request<LlmSettings | null>("GET", "/settings/llm"),
      setLlm: (input: LlmSettingsInput) => this.request<LlmSettings>("PUT", "/settings/llm", input),
      /** Round-trips a tiny chat request; throws with the provider's message on failure. */
      testLlm: () => this.request<{ reply: string }>("POST", "/settings/llm/test", {}),
    };
  }

  /** Repository connectors, cached branches and sync controls for one project. */
  repositories(org: string, project: string) {
    const base = `/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/repositories`;
    const path = (id: string) => `${base}/${encodeURIComponent(id)}`;
    return {
      list: () => this.request<Repository[]>("GET", base),
      create: (input: CreateRepositoryRequest) => this.request<Repository>("POST", base, input),
      get: (id: string) => this.request<Repository>("GET", path(id)),
      update: (id: string, input: UpdateRepositoryRequest) => this.request<Repository>("PATCH", path(id), input),
      remove: (id: string) => this.request<{ status: "ok" }>("DELETE", path(id), {}),
      /** Best-effort cache refresh: the repository carries branch-level result rows. */
      sync: (id: string) => this.request<RepositorySyncResponse>("POST", `${path(id)}/sync`, {}),
      /** Lists remote branches using unsaved credentials before a connector is created. */
      discoverBranches: (input: DiscoverRepositoryBranchesRequest) =>
        this.request<RemoteBranchesResponse>("POST", `${base}/remote-branches`, input),
      remoteBranches: (id: string) => this.request<RemoteBranchesResponse>("GET", `${path(id)}/remote-branches`),
      setBranches: (id: string, input: SetRepositoryBranchesRequest) =>
        this.request<Repository>("PUT", `${path(id)}/branches`, input),
      tree: (id: string, input: { branch?: string | undefined; path?: string | undefined; offset?: number | undefined }) => {
        const query = new URLSearchParams();
        if (input.branch !== undefined && input.branch !== "") query.set("branch", input.branch);
        if (input.path !== undefined && input.path !== "") query.set("path", input.path);
        if (input.offset !== undefined && input.offset > 0) query.set("offset", String(input.offset));
        const qs = query.toString();
        return this.request<RepositoryTreeResponse>("GET", `${path(id)}/code/tree${qs === "" ? "" : `?${qs}`}`);
      },
      file: (id: string, input: { branch?: string | undefined; path: string }) => {
        const query = new URLSearchParams({ path: input.path });
        if (input.branch !== undefined && input.branch !== "") query.set("branch", input.branch);
        return this.request<RepositoryFileResponse>("GET", `${path(id)}/code/file?${query.toString()}`);
      },
      search: (id: string, input: { branch?: string | undefined; query: string; mode: RepositorySearchMode }) => {
        const query = new URLSearchParams({ query: input.query, mode: input.mode });
        if (input.branch !== undefined && input.branch !== "") query.set("branch", input.branch);
        return this.request<RepositorySearchResponse>("GET", `${path(id)}/code/search?${query.toString()}`);
      },
    };
  }

  /** Write-only organization secrets. Values are sent once and never returned. */
  secrets(org: string) {
    return this.secretOperations(`/orgs/${encodeURIComponent(org)}/secrets`);
  }

  /** Project-scoped secrets; organization secrets stay under `secrets(org)`. */
  projectSecrets(org: string, project: string) {
    return this.secretOperations(`/orgs/${encodeURIComponent(org)}/projects/${encodeURIComponent(project)}/secrets`);
  }

  private secretOperations(base: string) {
    const path = (id: string) => `${base}/${encodeURIComponent(id)}`;
    return {
      list: () => this.request<Secret[]>("GET", base),
      create: (input: CreateSecretRequest) => this.request<Secret>("POST", base, input),
      update: (id: string, input: UpdateSecretRequest) => this.request<Secret>("PATCH", path(id), input),
      rotate: (id: string, input: RotateSecretRequest) => this.request<Secret>("POST", `${path(id)}/rotate`, input),
      remove: (id: string) => this.request<{ status: "ok" }>("DELETE", path(id), {}),
      versions: (id: string) => this.request<SecretVersion[]>("GET", `${path(id)}/versions`),
    };
  }
}
import type { ArtifactUpload, FieldPatch, FieldSettings, FieldSettingsSave, FieldSnapshot, FieldUsage, TicketArtifact } from "./handoff.js";
