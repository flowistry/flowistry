import type {
  AgentToolCall, ChatMessage, ChatReply, CommandRequest, CommandResult, CompletionReply, TokenUsage,
  DynamicText, GraphNode, LlmCallOptions, MemoryBundle, MemoryRequirement, OpenAiTool, PipelineToolDefinition, TicketComment,
  TicketEditField, FieldDefinition, FieldSnapshot, ChildRun, RunSnapshot, createTicketSchema, z,
} from "@flowistry/core";

export type Ports = Record<string, string>;

export type LlmChatOptions = LlmCallOptions & {
  tools?: readonly OpenAiTool[];
  agentNodeId?: string;
};

/**
 * The worker's model access. `complete` is the single-turn call an LLM node makes; `chat` takes a
 * whole conversation and can offer tools, which is what an Agent needs.
 */
export interface LlmClient {
  complete(prompt: string, opts: LlmCallOptions & { llmNodeId?: string }): Promise<CompletionReply | string>;
  chat(messages: ChatMessage[], opts: LlmChatOptions): Promise<ChatReply>;
}
export type LlmProvider = LlmClient;
export type BoardReader = (kind: "board.types" | "board.columns", boardId?: string) => Promise<{ id: string; name: string }[]>;

/** A ticket change an Edit ticket node asks the worker to write. */
export type TicketChanges = { ticketId: string; labels?: string[] } & Partial<Record<Exclude<TicketEditField, "labels">, string>>;
/** Injected by the worker: applies the change and reports the ticket's number. */
export type TicketEditor = (changes: TicketChanges) => Promise<{ number: number }>;
export type TicketCreateInput = z.input<typeof createTicketSchema> & { dedupeKey?: string | undefined };
export type TicketCreator = (input: TicketCreateInput) => Promise<{ id: string; number: number; boardId: string }>;

/** Every field a Get ticket details node reads back. Both dates are plain `YYYY-MM-DD`. */
export interface TicketDetails extends Partial<FieldSnapshot> {
  id: string; boardId: string; number: number; title: string; description: string; statusId: string; typeId: string;
  labels: string[]; createdBy: string; createdAt: string; updatedAt: string;
}

/** Injected by the worker: finds a ticket in the run's project, by ID or by board number. */
export type TicketReader = (ref: string) => Promise<TicketDetails>;

/** Injected by the worker: reads a ticket's comment thread, oldest first. */
export type TicketCommentsReader = (ref: string) => Promise<TicketComment[]>;
/** Injected by the worker: posts a pipeline-authored comment on a ticket. */
export type TicketCommentWriter = (input: { ticketId: string; body: string }) => Promise<TicketComment>;

export interface RepositoryListInput {
  repository?: string | undefined;
  branch?: string | undefined;
  path?: string | undefined;
}
export interface RepositoryReadInput {
  repository?: string | undefined;
  branch?: string | undefined;
  path: string;
}
export interface RepositorySearchInput {
  repository?: string | undefined;
  branch?: string | undefined;
  query: string;
  path?: string | undefined;
}

/** Code lookup against locally cached, up-to-date tracked branches of this project's repositories. */
export interface RepositoryReader {
  listFiles(input: RepositoryListInput): Promise<unknown>;
  readFile(input: RepositoryReadInput): Promise<unknown>;
  search(input: RepositorySearchInput): Promise<unknown>;
}

export interface GitCloneInput {
  repository?: string | undefined;
  directory?: string | undefined;
  sourceBranch?: string | undefined;
}
export interface GitCloneResult {
  repositoryId: string;
  repository: string;
  directory: string;
  branch: string;
  commit: string;
}
export interface GitCommitInput {
  repository?: string | undefined;
  message: string;
  branch?: string | undefined;
}
export interface GitCommitResult { commit: string; branch: string; changed: boolean }
export interface GitMergeInput {
  repository?: string | undefined;
  sourceBranch?: string | undefined;
  targetBranch?: string | undefined;
}
export interface GitMergeResult {
  repository: string;
  sourceBranch: string;
  targetBranch: string;
  commit: string;
  conflictedFiles: string[];
}
export interface GitPushInput {
  repository?: string | undefined;
  branch?: string | undefined;
}
export interface GitPushResult {
  repositoryId: string;
  repository: string;
  branch: string;
  ref: string;
  commit: string;
}
export interface GitDiffInput {
  repository?: string | undefined;
  mode?: "working" | "staged" | "unstaged" | "base" | undefined;
  path?: string | undefined;
  maxBytes?: number | undefined;
}
export interface GitDiffResult {
  repositoryId: string;
  repository: string;
  branch: string;
  mode: "working" | "staged" | "unstaged" | "base";
  diff: string;
  stat: string;
  files: string[];
  changed: boolean;
  truncated: boolean;
}

export interface FileReadInput {
  path: string;
  root?: string | undefined;
  startLine?: number | undefined;
  endLine?: number | undefined;
  maxBytes: number;
  lineNumbers: boolean;
}
export interface FileReadResult {
  path: string;
  content: string;
  startLine: number;
  endLine: number;
  totalLines: number;
  bytes: number;
  truncated: boolean;
}
export interface FileCreateInput {
  path: string;
  content: string;
  root?: string | undefined;
  maxBytes: number;
  createParents: boolean;
}
export interface FileWriteInput extends FileCreateInput {}
export interface FileMutationResult { path: string; bytes: number; created: boolean }
export interface FileEditInput {
  path: string;
  oldText: string;
  newText: string;
  root?: string | undefined;
  maxBytes: number;
  replaceAll: boolean;
}
export interface FileEditResult { path: string; replacements: number; bytes: number }
export interface FileDeleteInput {
  path: string;
  root?: string | undefined;
  allowDirectories: boolean;
}
export interface FileDeleteResult { path: string; type: "file" | "directory" }
export interface FileListInput {
  path?: string | undefined;
  root?: string | undefined;
  recursive: boolean;
  includeDirectories: boolean;
  maxEntries: number;
}
export interface FileListEntry {
  path: string;
  type: "file" | "directory" | "symlink" | "other";
}
export interface FileListResult { path: string; entries: FileListEntry[]; truncated: boolean }
export interface GrepInput {
  pattern: string;
  path?: string | undefined;
  glob?: string | undefined;
  root?: string | undefined;
  caseSensitive: boolean;
  fixedStrings: boolean;
  respectGitignore: boolean;
  maxResults: number;
}
export interface GrepMatch { path: string; line: number; column: number; text: string }
export interface GrepResult { pattern: string; path: string; matches: GrepMatch[]; truncated: boolean }

/** Workspace-scoped File I/O service injected into agent tools. */
export interface WorkspaceFiles {
  read(input: FileReadInput): Promise<FileReadResult>;
  create(input: FileCreateInput): Promise<FileMutationResult>;
  write(input: FileWriteInput): Promise<FileMutationResult>;
  edit(input: FileEditInput): Promise<FileEditResult>;
  delete(input: FileDeleteInput): Promise<FileDeleteResult>;
  list(input: FileListInput): Promise<FileListResult>;
  grep(input: GrepInput): Promise<GrepResult>;
}

/** Diagnostics a handler may attach to its step, shown beside the run on the run page. */
export interface RunTrace {
  usage?: TokenUsage;
  tools?: AgentToolCall[];
  turns?: number;
  /** Memory entries a node used, so the run says what it knew. */
  context?: { key: string; verifiedAt: string }[];
}

/** What the worker hands to nodes that read or write project data. */
export interface RunData {
  review?: (operation: import("@flowistry/core").ReviewOperation, inputs: Ports) => Promise<Ports>;
  readFieldDefinitions?: (ticketId?: string) => Promise<FieldDefinition[]>;
  ticketId?: string | null;
  readonly action?: RunSnapshot["action"];
  handoff?: <T>(ticketId: string, action: "fields" | "publish" | "list" | "get" | "approval" | "linkRun" | "addAction" | "removeAction" | "getActions", input?: unknown) => Promise<T>;
  readArtifactFile?: (path: string, root?: string) => Promise<Buffer>;
  writeArtifactFile?: (path: string, bytes: Buffer, root?: string) => Promise<void>;
  executeChildren?: (targets: string[], values: Ports, wait: boolean, seconds: number, inputNodeId?: string, allowDisabled?: boolean) => Promise<ChildRun[]>;
  readBoard?: BoardReader;
  editTicket?: TicketEditor;
  createTicket?: TicketCreator;
  readTicket?: TicketReader;
  /** Reads a ticket's comments in chronological order. */
  readTicketComments?: TicketCommentsReader;
  /** Adds a comment to a ticket as this pipeline run. */
  addTicketComment?: TicketCommentWriter;
  /** Code lookup from the local mirror cache of this project's connected repositories. */
  readRepository?: RepositoryReader;
  /** Workspace File I/O and ripgrep search for agent tools. */
  files?: WorkspaceFiles;
  /** Pipeline tools selected by Agent nodes in this run, keyed by pipeline tool key. */
  pipelineTools?: Record<string, PipelineToolDefinition>;
  /** Resolves a project's memory against what a node asked for. */
  readMemory?: (requirements: readonly MemoryRequirement[]) => Promise<MemoryBundle>;
  /** Runs a command in the job workspace via the bounded local executor. */
  runCommand?: (request: CommandRequest) => Promise<CommandResult>;
  /** Writes a line (or block) to the run log from a logging node. */
  log?: (text: string, level?: "debug" | "info" | "warn" | "error") => void;
  /** Aborted when the job is cancelled or loses its lease, so long waits stop promptly. */
  signal?: AbortSignal | undefined;
  /** Clones a connected repository's local mirror into the workspace. */
  cloneRepository?: (input: GitCloneInput) => Promise<GitCloneResult>;
  /** Stages and commits workspace changes, optionally on a new or existing branch. */
  commitChanges?: (input: GitCommitInput) => Promise<GitCommitResult>;
  /** Merges in the workspace, keeping an unresolved index available to the conflict path. */
  mergeBranches?: (input: GitMergeInput) => Promise<GitMergeResult>;
  /** Pushes a local branch to the run-scoped namespace in the server's mirror cache. */
  pushBranch?: (input: GitPushInput) => Promise<GitPushResult>;
  /** Pushes the current branch through the server to the upstream remote. */
  pushUpstream?: (input: GitPushInput) => Promise<GitPushResult>;
  /** Reads the working tree, staged, unstaged or run-base diff from the workspace. */
  diffRepository?: (input: GitDiffInput) => Promise<GitDiffResult>;
}

/** Mutable state shared by nodes within one run (for example the last built Docker image). */
export interface RunState {
  ticketBranch?: Ports;
  dockerImage?: string | undefined;
}

/** Everything one node handler may use. Handlers receive already-rendered input text. */
export interface NodeContext {
  node: GraphNode;
  /** Wired values, with template fields replaced by their rendered text. */
  inputs: Ports;
  /** Deferred comparisons use the same expression scope as the other inputs. */
  renderInput?: (template: DynamicText) => string;
  /** The values that seeded a source node's ports; ordinary nodes receive `inputs`. */
  seed: Ports;
  llm: LlmClient;
  data: RunData;
  /** Handlers that do more than map inputs to outputs may leave notes for the run trace. */
  trace: RunTrace;
  /** Frozen at run start, so `$now`/`$today` render the same on a rerun. */
  clock: { now: string; today: string };
  /** Run-scoped handoff values shared between cooperating nodes. */
  run?: RunState | undefined;
}

export type NodeHandler = (ctx: NodeContext) => Ports | Promise<Ports>;

const noLlm = () => {
  throw new Error("LLM connection is not configured. Set it in Flowistry settings.");
};

export const missingLlm: LlmClient = { complete: noLlm, chat: noLlm };
export const missingEditor: TicketEditor = () => {
  throw new Error("Ticket editing is unavailable in this worker.");
};
export const missingReader: TicketReader = () => {
  throw new Error("Ticket lookup is unavailable in this worker.");
};
export const missingCommentsReader: TicketCommentsReader = () => {
  throw new Error("Ticket comment reading is unavailable in this worker.");
};
export const missingCommentWriter: TicketCommentWriter = () => {
  throw new Error("Ticket commenting is unavailable in this worker.");
};
export const missingBoard: BoardReader = () => {
  throw new Error("Project board data is unavailable.");
};
export const missingRepository: RepositoryReader = {
  listFiles: async () => { throw new Error("Repository lookup is unavailable in this worker."); },
  readFile: async () => { throw new Error("Repository lookup is unavailable in this worker."); },
  search: async () => { throw new Error("Repository lookup is unavailable in this worker."); },
};
export const missingFiles: WorkspaceFiles = {
  read: async () => { throw new Error("Workspace file access is unavailable in this worker."); },
  create: async () => { throw new Error("Workspace file access is unavailable in this worker."); },
  write: async () => { throw new Error("Workspace file access is unavailable in this worker."); },
  edit: async () => { throw new Error("Workspace file access is unavailable in this worker."); },
  delete: async () => { throw new Error("Workspace file access is unavailable in this worker."); },
  list: async () => { throw new Error("Workspace file access is unavailable in this worker."); },
  grep: async () => { throw new Error("Workspace search is unavailable in this worker."); },
};
export const missingMemory = async () => {
  throw new Error("Project memory is unavailable in this worker.");
};
export const missingCommand = async () => {
  throw new Error("Command execution is unavailable in this worker.");
};
export const missingGitClone = async (): Promise<GitCloneResult> => {
  throw new Error("Repository cloning is unavailable in this worker.");
};
export const missingGitCommit = async (): Promise<GitCommitResult> => {
  throw new Error("Committing changes is unavailable in this worker.");
};
export const missingGitMerge = async (): Promise<GitMergeResult> => {
  throw new Error("Merging branches is unavailable in this worker.");
};
export const missingGitPush = async (): Promise<GitPushResult> => {
  throw new Error("Pushing branches is unavailable in this worker.");
};
export const missingGitDiff = async (): Promise<GitDiffResult> => {
  throw new Error("Reading git diffs is unavailable in this worker.");
};
