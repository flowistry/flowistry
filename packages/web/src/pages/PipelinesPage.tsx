import MarkdownEditor from "../components/MarkdownEditor.js";
import ActionEditor, { blankAction, type ControlRenderer } from "../components/ActionEditor.js";
import { fieldsProblem, type ActionResources } from "../components/ActionForm.js";
import { actionFormSchema, actionKey, previewTemplate, type TicketAction, type ActionForm, type ActionInputConfig } from "@flowistry/core";
import { FieldInput, seedRunValues } from "../components/PipelineField.js";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type Dispatch, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import {
  approvalFormats, approvalKey, approvalOnly, isApprovalTrigger, reviewPort, type ApprovalMode, type ReviewItemConfig,
  DEFAULT_PIPELINE_COLOR, DEFAULT_PIPELINE_ICON, PIPELINE_RUN_RETENTION_MAX, reasoningEfforts, type ReasoningEffort,
  approvalItemLimit, approvalOptionLimit, approvalOutputProperties, approvalOutputRules, approvalOutputSchema, modelApprovalFormats, type ApprovalOutput,
  analyzeLoops, BRANCH_COMPARE_LABELS, BRANCH_CONDITION_LABELS, branchCompareTypes,
  branchConditionsFor, configurableInputs, dynamicFieldsOf, executionOrder, expressionScope, fieldText, flowEdgeActive,
  flowOutputs, switchProblem, type SwitchCase,
  grants, isUnaryBranch, isTemplate, JSON_INPUT, LOG_LEVEL_LABELS, logLevels, isBoardLookup, isTicketSource, llmUsesFields, manualInputNodes, nodeCatalog, nodeOutputs, nodePreventsManualChanges, resolveInputNodeRef, ticketSourceMatches,
  buildStructuredJsonSchema, structuredFieldsProblem, STRUCTURED_FIELD_LIMITS, STRUCTURED_FIELD_TYPES, STRUCTURED_ITEM_TYPES,
  PORT_TYPES, portType, runEntry, runValues, textOfValue, ticketTriggers,
  DEFAULT_AGENT_MESSAGE_LIMIT, DEFAULT_MEMORY_REQUIREMENTS, MAX_LLM_TIMEOUT_SECONDS, MIN_AGENT_MESSAGE_LIMIT, upstreamOf,
  PIPELINE_TOOL_DEFAULT_ICON, PIPELINE_TOOL_DESCRIPTION_LIMIT, PIPELINE_TOOL_ICON_CHOICES, PIPELINE_TOOL_NAME_RE, PIPELINE_TOOL_PRESETS_LIMIT,
  pipelineToolIcon, pipelineToolKey, toolDefinitions,
  actionContextFields, isPipelineInputSystemField, PIPELINE_INPUT_SYSTEM_FIELDS, ticketStatusIcons, ticketStatusColors,
  TICKET_EVENT_LABELS, TRIGGER_FIELD_TYPES, triggerFields, GIT_DIFF_MODE_LABELS, gitDiffModes,
  pipelineFolderColors, pipelineFolderIconChoices,
  DOCKER_NETWORK_LABELS, DOCKER_WORKSPACE_ACCESS_LABELS, dockerNetworkModes, dockerWorkspaceAccessModes, httpMethods,
  type DockerNetworkMode, type DockerWorkspaceAccess, type HttpMethod,
  type AuthContext, type Board, type BranchCompareType, type BranchCondition, type DynamicFieldKey, type DynamicText, type LogLevel,
  type Graph, type GraphNode, type JsonField, type JsonFieldItem, type LlmProviderCatalog, type FlowistryClient, type NodeResult, type Organization,
  type Pipeline, type PipelineFolder, type PipelineFolderColor, type PipelineRun, type PipelineRunDetail, type PipelineState, type Repository, type GitDiffMode,
  type TicketStatusColor, type TicketStatusIcon,
  type MemoryRequirement, type PipelineSummary, type PipelineToolDefinition, type PipelineToolPreset, type PortType, type Project, type PromptTemplate, type StructuredItemType, type TicketTrigger,
  type ToolKind, type ToolSettings, type TriggerField,
} from "@flowistry/core";
import { paths, navigate, type PipelineTab, type RunTab } from "../router.js";
import { useResource } from "../useResource.js";
import { cleanupRemovedProjectImages, uploadProjectImage } from "../projectImage.js";
import Link from "../components/Link.js";
import Alert from "../components/Alert.js";
import Checkbox from "../components/Checkbox.js";
import PageHeader from "../components/PageHeader.js";
import RowActions from "../components/RowActions.js";
import Modal from "../components/Modal.js";
import { Select } from "../components/Select.js";
import PipelineCanvas from "../components/PipelineCanvas.js";
import { ZoomableImage } from "../components/ImageLightbox.js";
import RunNodeInspector from "../components/RunNodeInspector.js";
import ReviewItemsEditor, { newReviewItem, reviewProblem } from "../components/ReviewItemsEditor.js";
import SwitchCasesEditor from "../components/SwitchCasesEditor.js";
import { PackedJson } from "../components/JsonTree.js";
import RunResourceCharts from "../components/RunResourceCharts.js";
import { NodeTokenUsage, RunTokenUsage, TokenSummary } from "../components/RunTokenUsage.js";
import { DynamicField, NodeInputs, NodePreview, type NodeInputEntry, type NodeInputGroup } from "../components/DynamicField.js";
import { ExpressionInputs } from "../components/ExpressionSuggestions.js";
import { repairPrompt } from "../components/templateHighlight.js";
import { useDescriptionImages } from "../components/useDescriptionImages.js";
import { AgentToolsModal, AgentToolsSummary } from "../components/AgentTools.js";
import { NODE_ICONS } from "../components/NodePicker.js";
import { StatusIcon, StatusStylePicker, statusChipClass } from "../components/StatusIcon.js";
import { iconFor } from "../components/iconMap.js";
import EmptyState from "../components/EmptyState.js";
import { ActivityIcon, ArrowLeftIcon, CalendarIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, CircleMinusIcon, CirclePauseIcon, CopyIcon, ErrorIcon, EyeIcon, FolderIcon, FolderOpenIcon, FolderPlusIcon, HistoryIcon, InterruptedIcon,
  BookOpenIcon, InfoIcon, LockIcon, PipelineIcon, PlusIcon, RenameIcon, RunIcon, RunningIcon, SaveIcon, SearchIcon, SettingsIcon, StarIcon, SuccessIcon, TrashIcon,
  BotIcon, BugIcon, CollapseIcon, EditIcon, ExpandIcon, FileTextIcon, FlaskIcon, GripIcon, JsonFileIcon, PackageIcon, PuzzleIcon, RocketIcon,
  ShieldCheckIcon, SparklesIcon, RedoIcon, UndoIcon, WarningIcon, WrenchIcon, XIcon, ZapIcon } from "../components/icons.js";
import { apiErrorMessage, BRANCH_COMPARE_PLACEHOLDER, btnDanger, btnPrimary, btnSecondary, formatDuration, formatRelative, inputCls, Loading, PORT_TYPE_STYLE, RUN_STATUS, runDuration, runStatusIconCls, textareaCls } from "../components/ui.js";

type Api = ReturnType<FlowistryClient["pipelines"]>;
type PipelineSettingsTab = "general" | "tools" | "danger";
interface Props {
  client: FlowistryClient; ctx: AuthContext; org: Organization; project: Project;
  pipelineId: string | undefined; tab: PipelineTab; runId: string | undefined; runTab?: RunTab | undefined;
}

export default function PipelinesPage({ client, ctx, org, project, pipelineId, tab, runId, runTab }: Props) {
  const api = useMemo(() => client.pipelines(org.slug, project.id), [client, org.slug, project.slug]);
  const listPath = paths.project(org.slug, project.productSlug, project.slug, "pipelines");
  const crumbs = [{ label: org.name, to: paths.org(org.slug) }, { label: project.productName, to: paths.product(org.slug, project.productSlug) },
    { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) }];
  const canWrite = grants(ctx.permissions, "project:write");
  if (pipelineId !== undefined) {
    return <PipelineDetail api={api} client={client} id={pipelineId} ctx={ctx} org={org} project={project}
      listPath={listPath} tab={tab} runId={runId} runTab={runTab} />;
  }
  return <PipelineList api={api} canWrite={canWrite} crumbs={[...crumbs, { label: "Pipelines" }]}
    project={project} openPath={id => paths.pipeline(org.slug, project.productSlug, project.slug, id)} />;
}

interface FolderNode extends PipelineFolder { children: FolderNode[] }

interface FolderStats {
  total: number; enabled: number; disabled: number;
  failed: number; neverRun: number;
  latest: NonNullable<PipelineSummary["latestRun"]> | null;
}

type PipelineFilter = "all" | "favorites" | "enabled" | "disabled" | "failed" | "recent";

interface RowDrop { targetId: string; targetSlot: string; position: "before" | "after" }
type PipelineDrop =
  | { kind: "folder"; folderId: string }
  | { kind: "row"; targetId: string; slot: string; folderId: string | null; position: "before" | "after" }
  | { kind: "root" };
type DragPayload =
  | { kind: "pipeline"; item: PipelineSummary }
  | { kind: "folder"; folder: PipelineFolder };

const PIPELINE_STATE = {
  enabled: { label: "Enabled", icon: ZapIcon, color: "text-green-600 dark:text-green-400" },
  disabled: { label: "Disabled", icon: CirclePauseIcon, color: "text-red-600 dark:text-red-400" },
};

const stateHelp = {
  disabled: "Pause new runs and ticket triggers. Tool presets stay available to Agents.",
  enabled: "Run on demand or when a ticket trigger in the saved Flow matches an event in this project.",
};

/** Shared on/off switch used by pipeline creation and pipeline settings. */
function PipelineStateToggle({ state, disabled, onChange, describedBy }: {
  state: PipelineState; disabled: boolean; onChange: (state: PipelineState) => void; describedBy?: string | undefined;
}) {
  return <button type="button" role="switch" aria-label="Enable pipeline" aria-checked={state === "enabled"}
    disabled={disabled} aria-describedby={describedBy}
    className="flex shrink-0 cursor-pointer items-center gap-2 rounded-md text-sm font-medium disabled:cursor-default disabled:opacity-60"
    onClick={() => onChange(state === "enabled" ? "disabled" : "enabled")}>
    {PIPELINE_STATE[state].label}
    <span className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${state === "enabled" ? "bg-indigo-600" : "bg-slate-400 dark:bg-neutral-600"}`}>
      <span className={`size-4 rounded-full bg-white shadow transition-transform ${state === "enabled" ? "translate-x-4" : ""}`} />
    </span>
  </button>;
}

const FOLDER_FILTER_LABELS: Record<PipelineFilter, string> = {
  all: "All pipelines",
  favorites: "Favorites only",
  enabled: PIPELINE_STATE.enabled.label,
  disabled: PIPELINE_STATE.disabled.label,
  failed: "Last run failed",
  recent: "Ran in last 7 days",
};

const FOLDER_COLOR_STYLES: Record<PipelineFolderColor, { chip: string; swatch: string; panel: string }> = {
  slate: {
    chip: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-neutral-800 dark:text-neutral-200 dark:ring-neutral-700", swatch: "bg-slate-500",
    panel: "border-slate-200/80 bg-slate-100/70 dark:border-neutral-700/70 dark:bg-neutral-800/40",
  },
  indigo: {
    chip: "bg-indigo-50 text-indigo-700 ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30", swatch: "bg-indigo-500",
    panel: "border-indigo-200/80 bg-indigo-50/65 dark:border-indigo-500/25 dark:bg-indigo-500/[0.08]",
  },
  violet: {
    chip: "bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-500/30", swatch: "bg-violet-500",
    panel: "border-violet-200/80 bg-violet-50/65 dark:border-violet-500/25 dark:bg-violet-500/[0.08]",
  },
  fuchsia: {
    chip: "bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200 dark:bg-fuchsia-500/15 dark:text-fuchsia-300 dark:ring-fuchsia-500/30", swatch: "bg-fuchsia-500",
    panel: "border-fuchsia-200/80 bg-fuchsia-50/65 dark:border-fuchsia-500/25 dark:bg-fuchsia-500/[0.08]",
  },
  rose: {
    chip: "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/30", swatch: "bg-rose-500",
    panel: "border-rose-200/80 bg-rose-50/65 dark:border-rose-500/25 dark:bg-rose-500/[0.08]",
  },
  amber: {
    chip: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30", swatch: "bg-amber-500",
    panel: "border-amber-200/80 bg-amber-50/65 dark:border-amber-500/25 dark:bg-amber-500/[0.08]",
  },
  emerald: {
    chip: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30", swatch: "bg-emerald-500",
    panel: "border-emerald-200/80 bg-emerald-50/65 dark:border-emerald-500/25 dark:bg-emerald-500/[0.08]",
  },
  cyan: {
    chip: "bg-cyan-50 text-cyan-700 ring-cyan-200 dark:bg-cyan-500/15 dark:text-cyan-300 dark:ring-cyan-500/30", swatch: "bg-cyan-500",
    panel: "border-cyan-200/80 bg-cyan-50/65 dark:border-cyan-500/25 dark:bg-cyan-500/[0.08]",
  },
  sky: {
    chip: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30", swatch: "bg-sky-500",
    panel: "border-sky-200/80 bg-sky-50/65 dark:border-sky-500/25 dark:bg-sky-500/[0.08]",
  },
};

// The API stores the original icon choices. Render them consistently even without an emoji font.
const folderGlyphs: Record<string, typeof FolderIcon> = {
  "📁": FolderIcon, "🚀": RocketIcon, "🧩": PuzzleIcon, "⚙️": SettingsIcon, "🧪": FlaskIcon, "📦": PackageIcon,
  "🔍": SearchIcon, "🐛": BugIcon, "✨": SparklesIcon, "🛡️": ShieldCheckIcon, "📝": FileTextIcon, "🤖": BotIcon,
};
function FolderGlyph({ value }: { value: string }) {
  const Icon = Object.hasOwn(folderGlyphs, value) ? folderGlyphs[value] : undefined;
  return Icon ? <Icon aria-hidden="true" className="size-4" /> : <>{value}</>;
}

function buildFolderTree(folders: PipelineFolder[]): FolderNode[] {
  const map = new Map<string, FolderNode>();
  for (const folder of folders) map.set(folder.id, { ...folder, children: [] });
  const roots: FolderNode[] = [];
  for (const node of map.values()) {
    const parent = node.parentId === null ? undefined : map.get(node.parentId);
    if (parent === undefined) roots.push(node);
    else parent.children.push(node);
  }
  const sortNodes = (nodes: FolderNode[]): void => {
    nodes.sort((a, b) => a.name.localeCompare(b.name));
    for (const node of nodes) sortNodes(node.children);
  };
  sortNodes(roots);
  return roots;
}

function folderOptions(folders: PipelineFolder[], excludeId?: string): { id: string; label: string }[] {
  const tree = buildFolderTree(folders);
  const out: { id: string; label: string }[] = [];
  const walk = (nodes: FolderNode[], depth: number, skip?: string): void => {
    for (const node of nodes) {
      if (node.id === skip) continue;
      out.push({ id: node.id, label: `${"— ".repeat(depth)}${node.name}` });
      walk(node.children, depth + 1, skip);
    }
  };
  walk(tree, 0, excludeId);
  return out;
}

function emptyFolderStats(): FolderStats {
  return { total: 0, enabled: 0, disabled: 0, failed: 0, neverRun: 0, latest: null };
}

function addPipelineToStats(stats: FolderStats, item: PipelineSummary): void {
  stats.total += 1;
  if (item.state === "enabled") stats.enabled += 1;
  else stats.disabled += 1;
  const run = item.latestRun ?? null;
  if (run === null) stats.neverRun += 1;
  else {
    if (run.status === "failed" || run.status === "interrupted") stats.failed += 1;
    if (stats.latest === null || run.createdAt > stats.latest.createdAt) stats.latest = run;
  }
}

function mergeFolderStats(target: FolderStats, source: FolderStats): void {
  target.total += source.total;
  target.enabled += source.enabled;
  target.disabled += source.disabled;
  target.failed += source.failed;
  target.neverRun += source.neverRun;
  if (source.latest !== null && (target.latest === null || source.latest.createdAt > target.latest.createdAt)) {
    target.latest = source.latest;
  }
}

function computeFolderStatsMap(roots: FolderNode[], pipelines: PipelineSummary[]): Map<string, FolderStats> {
  const byFolder = new Map<string, PipelineSummary[]>();
  for (const item of pipelines) {
    if (item.folderId === null) continue;
    const list = byFolder.get(item.folderId) ?? [];
    list.push(item);
    byFolder.set(item.folderId, list);
  }
  const map = new Map<string, FolderStats>();
  const walk = (node: FolderNode): FolderStats => {
    const stats = emptyFolderStats();
    for (const item of byFolder.get(node.id) ?? []) addPipelineToStats(stats, item);
    for (const child of node.children) mergeFolderStats(stats, walk(child));
    map.set(node.id, stats);
    return stats;
  };
  for (const root of roots) walk(root);
  return map;
}

function PipelineList({ api, canWrite, crumbs, project, openPath }: {
  api: Api; canWrite: boolean; crumbs: { label: string; to?: string }[]; project: Project; openPath: (id: string) => string;
}) {
  const list = useResource(api.list, [api]);
  const folders = useResource(api.folders, [api]);
  const [name, setName] = useState("");
  const [newIcon, setNewIcon] = useState<TicketStatusIcon>(DEFAULT_PIPELINE_ICON);
  const [newColor, setNewColor] = useState<TicketStatusColor>(DEFAULT_PIPELINE_COLOR);
  const [newState, setNewState] = useState<PipelineState>("disabled");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState<{ folderId: string | null } | null>(null);
  const [createFolderId, setCreateFolderId] = useState("");
  const [removing, setRemoving] = useState<PipelineSummary | null>(null);
  const [moving, setMoving] = useState<PipelineSummary | null>(null);
  const [folderModal, setFolderModal] = useState<{ folder?: PipelineFolder; parentId: string | null } | null>(null);
  const [removingFolder, setRemovingFolder] = useState<PipelineFolder | null>(null);
  const [favoriteBusyId, setFavoriteBusyId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PipelineFilter>("all");
  const [drag, setDrag] = useState<DragPayload | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [rowDrop, setRowDrop] = useState<RowDrop | null>(null);
  const [rootDropOver, setRootDropOver] = useState(false);
  const [dragPointer, setDragPointer] = useState<{ x: number; y: number } | null>(null);
  const dragItemRef = useRef<DragPayload | null>(null);
  const pipelineDropRef = useRef<PipelineDrop | null>(null);
  const applyPipelineDropRef = useRef<(payload: DragPayload, target: PipelineDrop) => void>(() => {});
  const collapsedKey = `flowistry:pipeline-folders-collapsed:${project.id}`;
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(collapsedKey);
      if (raw !== null) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) return new Set(parsed.filter((value): value is string => typeof value === "string"));
      }
    } catch { /* storage may be unavailable */ }
    return new Set();
  });
  useEffect(() => {
    try { localStorage.setItem(collapsedKey, JSON.stringify([...collapsed])); } catch { /* optional */ }
  }, [collapsedKey, collapsed]);

  const folderList = folders.data ?? [];
  const pipelineList = list.data ?? [];
  const folderTree = useMemo(() => buildFolderTree(folderList), [folderList]);
  const foldersById = useMemo(() => new Map(folderList.map(folder => [folder.id, folder])), [folderList]);
  const folderPaths = useMemo(() => {
    const map = new Map<string, string>();
    for (const folder of folderList) {
      const names: string[] = [];
      let cursor: string | null = folder.id;
      const seen = new Set<string>();
      while (cursor !== null && !seen.has(cursor)) {
        seen.add(cursor);
        const row = foldersById.get(cursor);
        if (row === undefined) break;
        names.unshift(row.name);
        cursor = row.parentId;
      }
      map.set(folder.id, names.join(" / "));
    }
    return map;
  }, [folderList, foldersById]);
  const isFiltering = query.trim() !== "" || filter !== "all";
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const now = Date.now();
    return pipelineList.filter(item => {
      if (filter === "favorites" && !item.favorite) return false;
      if (filter === "enabled" && item.state !== "enabled") return false;
      if (filter === "disabled" && item.state !== "disabled") return false;
      if (filter === "failed" && !(item.latestRun && (item.latestRun.status === "failed" || item.latestRun.status === "interrupted"))) return false;
      if (filter === "recent") {
        const at = item.latestRun === null || item.latestRun === undefined ? Number.NaN : Date.parse(item.latestRun.createdAt);
        if (!Number.isFinite(at) || now - at > 7 * 24 * 60 * 60 * 1000) return false;
      }
      if (needle !== "") {
        const path = item.folderId === null ? "" : folderPaths.get(item.folderId) ?? "";
        if (!`${item.name} ${path}`.toLowerCase().includes(needle)) return false;
      }
      return true;
    });
  }, [pipelineList, query, filter, folderPaths]);
  const statsById = useMemo(() => computeFolderStatsMap(folderTree, filtered), [folderTree, filtered]);
  const [searchCollapsed, setSearchCollapsed] = useState(new Set<string>());
  const visibleCollapsed = isFiltering ? searchCollapsed : collapsed;
  const setVisibleCollapsed = isFiltering ? setSearchCollapsed : setCollapsed;
  const hasSomething = filtered.length > 0 || (!isFiltering && folderTree.length > 0);
  const loading = (list.data === undefined && list.error === null) || (folders.data === undefined && folders.error === null);
  const listError = list.error ?? folders.error;

  async function mutate(action: () => Promise<void>) {
    setBusy(true); setError("");
    try { await action(); }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }
  async function create() {
    await mutate(async () => {
      const trimmed = name.trim();
      if (trimmed === "") return;
      const created = await api.create(trimmed, {
        folderId: createFolderId === "" ? null : createFolderId,
        icon: newIcon, color: newColor, state: newState,
      });
      navigate(openPath(created.id));
    });
  }
  function openCreate(folderId: string | null) {
    setName(""); setCreateFolderId(folderId ?? ""); setError("");
    setNewIcon(DEFAULT_PIPELINE_ICON); setNewColor(DEFAULT_PIPELINE_COLOR); setNewState("disabled");
    setCreating({ folderId });
  }
  function openFolderModal(parentId: string | null, folder?: PipelineFolder) {
    setError("");
    setFolderModal(folder === undefined ? { parentId } : { parentId, folder });
  }
  async function toggleFavorite(item: PipelineSummary) {
    setFavoriteBusyId(item.id); setError("");
    try { await api.favorite(item.id, !item.favorite); list.reload(); }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setFavoriteBusyId(null); }
  }
  async function movePipeline(item: PipelineSummary, folderId: string | null) {
    if ((item.folderId ?? null) === folderId) { setMoving(null); return; }
    await mutate(async () => {
      await api.move(item.id, folderId);
      await list.reload();
      setMoving(null);
    });
  }
  async function moveFolder(folder: PipelineFolder, parentId: string | null) {
    if ((folder.parentId ?? null) === parentId) return;
    await mutate(async () => {
      await api.updateFolder(folder.id, { parentId });
      await Promise.all([folders.reload(), list.reload()]);
    });
  }
  function isFolderDescendant(ancestorId: string, candidateId: string): boolean {
    let cursor: string | null = foldersById.get(candidateId)?.parentId ?? null;
    const seen = new Set<string>();
    while (cursor !== null && !seen.has(cursor)) {
      if (cursor === ancestorId) return true;
      seen.add(cursor);
      cursor = foldersById.get(cursor)?.parentId ?? null;
    }
    return false;
  }
  function beginDrag(payload: DragPayload, event: ReactPointerEvent) {
    if (!canWrite || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    dragItemRef.current = payload;
    pipelineDropRef.current = null;
    setError("");
    setDrag(payload);
    setDragOver(null);
    setRowDrop(null);
    setRootDropOver(false);
    setDragPointer({ x: event.clientX, y: event.clientY });
  }
  function startPipelineDrag(item: PipelineSummary, event: ReactPointerEvent) {
    beginDrag({ kind: "pipeline", item }, event);
  }
  function startFolderDrag(folder: PipelineFolder, event: ReactPointerEvent) {
    beginDrag({ kind: "folder", folder }, event);
  }
  applyPipelineDropRef.current = (payload, target) => {
    if (target.kind === "root") {
      if (payload.kind === "pipeline") {
        if (payload.item.folderId !== null) void movePipeline(payload.item, null);
      } else if (payload.folder.parentId !== null) {
        void moveFolder(payload.folder, null);
      }
      return;
    }
    if (payload.kind === "pipeline") {
      const item = payload.item;
      if (target.kind === "folder") { void movePipeline(item, target.folderId); return; }
      if (target.kind === "row") {
        if (target.targetId === item.id) return;
        void mutate(async () => {
          await api.position(item.id, {
            folderId: target.folderId,
            ...(target.position === "before" ? { beforeId: target.targetId } : { afterId: target.targetId }),
          });
          await list.reload();
        });
      }
      return;
    }
    if (payload.kind === "folder" && target.kind === "folder") void moveFolder(payload.folder, target.folderId);
  };
  useEffect(() => {
    if (drag === null) return;
    const previousSelect = document.body.style.userSelect;
    const previousCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";
    function targetAt(x: number, y: number, payload: DragPayload): PipelineDrop | null {
      const element = document.elementFromPoint(x, y);
      if (!element) return null;
      if (element.closest("[data-pipeline-root-drop]")) return { kind: "root" };
      if (payload.kind === "pipeline") {
        const item = payload.item;
        const rowEl = element.closest<HTMLElement>("[data-pipeline-slot]");
        if (rowEl) {
          const targetId = rowEl.dataset.pipelineId;
          const slot = rowEl.dataset.pipelineSlot;
          const folder = rowEl.dataset.pipelineFolder ?? "";
          if (!targetId || !slot || targetId === item.id) return null;
          const rect = rowEl.getBoundingClientRect();
          return { kind: "row", targetId, slot, folderId: folder === "" ? null : folder,
            position: y < rect.top + rect.height / 2 ? "before" : "after" };
        }
        const folderEl = element.closest<HTMLElement>("[data-folder-drop]");
        const folderId = folderEl?.dataset.folderDrop;
        if (!folderId || folderId === item.folderId) return null;
        return { kind: "folder", folderId };
      }
      const folder = payload.folder;
      const folderEl = element.closest<HTMLElement>("[data-folder-drop]");
      const folderId = folderEl?.dataset.folderDrop;
      if (!folderId || folderId === folder.id || folderId === folder.parentId) return null;
      if (isFolderDescendant(folder.id, folderId)) return null;
      return { kind: "folder", folderId };
    }
    function update(event: PointerEvent) {
      const payload = dragItemRef.current;
      if (!payload) return;
      const target = targetAt(event.clientX, event.clientY, payload);
      pipelineDropRef.current = target;
      setDragOver(target?.kind === "folder" ? target.folderId : null);
      setRowDrop(target?.kind === "row" ? { targetId: target.targetId, targetSlot: target.slot, position: target.position } : null);
      setRootDropOver(target?.kind === "root");
      setDragPointer({ x: event.clientX, y: event.clientY });
    }
    function cancel() {
      dragItemRef.current = null;
      pipelineDropRef.current = null;
      setDrag(null);
      setDragOver(null);
      setRowDrop(null);
      setRootDropOver(false);
      setDragPointer(null);
    }
    function finish(event: PointerEvent) {
      const payload = dragItemRef.current;
      if (!payload) { cancel(); return; }
      const target = pipelineDropRef.current ?? targetAt(event.clientX, event.clientY, payload);
      cancel();
      if (target) applyPipelineDropRef.current(payload, target);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); cancel(); }
    }
    window.addEventListener("pointermove", update);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.userSelect = previousSelect;
      document.body.style.cursor = previousCursor;
      window.removeEventListener("pointermove", update);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", onKey);
    };
  }, [drag, foldersById]);
  function toggleFolder(id: string) {
    setVisibleCollapsed(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  async function saveFolder(input: { name: string; parentId: string | null; description: string; color: PipelineFolderColor; icon: string }) {
    await mutate(async () => {
      if (folderModal?.folder !== undefined) await api.updateFolder(folderModal.folder.id, input);
      else await api.createFolder(input);
      await Promise.all([folders.reload(), list.reload()]);
      setFolderModal(null);
    });
  }
  async function removeFolder(folder: PipelineFolder) {
    await mutate(async () => {
      await api.removeFolder(folder.id);
      await Promise.all([folders.reload(), list.reload()]);
      setRemovingFolder(null);
    });
  }
  // Keep the status column and folder rollups honest while a pipeline's latest run is in flight.
  useEffect(() => {
    if (!list.data?.some(p => p.latestRun?.status === "queued" || p.latestRun?.status === "running")) return;
    const timer = window.setTimeout(list.reload, 1000);
    return () => window.clearTimeout(timer);
  }, [list.data, list.reload]);
  const modalOpen = creating !== null || folderModal !== null || moving !== null || removingFolder !== null || removing !== null;
  const draggingId = drag?.kind === "pipeline" ? drag.item.id : null;
  const draggingFolderId = drag?.kind === "folder" ? drag.folder.id : null;
  return <>
    <PageHeader icon={PipelineIcon} crumbs={crumbs} title="Pipelines"
      actions={canWrite && <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btnSecondary} onClick={() => openFolderModal(null)}>
          <FolderPlusIcon aria-hidden="true" className="size-4" />New folder
        </button>
        <button type="button" className={btnPrimary} onClick={() => openCreate(null)}>
          <PlusIcon aria-hidden="true" className="size-4" />New pipeline
        </button>
      </div>} />
    <div className="@container space-y-4 px-4 py-5 sm:px-8">
      {(listError || (!modalOpen && error)) && <Alert variant="error">{listError || error}</Alert>}
      {!loading && !listError && (pipelineList.length > 0 || folderList.length > 0) && <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full @lg:max-w-sm @lg:flex-1">
          <SearchIcon aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <input className={`${inputCls} px-8!`} aria-label="Search pipelines and folders" placeholder="Search pipelines and folders"
            value={query} onChange={event => { setQuery(event.target.value); setSearchCollapsed(new Set()); }} />
          {query !== "" && <button type="button" aria-label="Clear search"
            className="absolute right-2 top-1/2 grid size-5 -translate-y-1/2 cursor-pointer place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-neutral-800"
             onClick={() => { setQuery(""); setSearchCollapsed(new Set()); }}><XIcon aria-hidden="true" className="size-3.5" /></button>}
        </div>
        <Select className="w-52 shrink-0" label="Filter pipelines" value={filter}
          onChange={value => { setFilter(value as PipelineFilter); setSearchCollapsed(new Set()); }}
          options={(Object.keys(FOLDER_FILTER_LABELS) as PipelineFilter[]).map(key =>
            ({ value: key, label: FOLDER_FILTER_LABELS[key] }))} />
        <span role="status" className="ml-auto hidden text-xs tabular-nums text-slate-500 @2xl:inline dark:text-neutral-400">
          {isFiltering && `${filtered.length} of `}{pipelineList.length} pipeline{pipelineList.length === 1 ? "" : "s"}
        </span>
        {folderTree.length > 0 && <div className="ml-auto flex items-center text-slate-500 @2xl:ml-1 dark:text-neutral-400">
          <button type="button" title="Expand all" aria-label="Expand all" className="grid size-9 cursor-pointer place-items-center rounded-md hover:bg-slate-200 dark:hover:bg-neutral-800"
            onClick={() => setVisibleCollapsed(new Set())}><ExpandIcon className="size-4" /></button>
          <button type="button" title="Collapse all" aria-label="Collapse all" className="grid size-9 cursor-pointer place-items-center rounded-md hover:bg-slate-200 dark:hover:bg-neutral-800"
            onClick={() => setVisibleCollapsed(new Set(folderList.map(folder => folder.id)))}><CollapseIcon className="size-4" /></button>
        </div>}
      </div>}
      {loading && <Loading label="Loading pipelines…" />}
      {!loading && !listError && pipelineList.length === 0 && folderList.length === 0 && (
        <EmptyState icon={PipelineIcon} title="No pipelines yet" description="Create a pipeline to get a connected workflow you can run and edit." />
      )}
      {!loading && !listError && (pipelineList.length > 0 || folderList.length > 0) && <>
        {hasSomething && <PipelineBrowser roots={folderTree} pipelines={filtered} statsById={statsById}
          foldersById={foldersById} openPath={openPath} canWrite={canWrite} collapsed={visibleCollapsed} toggleFolder={toggleFolder}
          draggingId={draggingId} draggingFolderId={draggingFolderId} dragOver={dragOver} favoriteBusyId={favoriteBusyId}
          isFiltering={isFiltering} onDragStart={startPipelineDrag} onFolderDragStart={startFolderDrag} rowDrop={rowDrop}
          onFavorite={item => void toggleFavorite(item)}
          onMove={item => { setError(""); setMoving(item); }}
          onDelete={item => { setError(""); setRemoving(item); }}
          onCreateInFolder={openCreate}
          onNewSubfolder={folderId => openFolderModal(folderId)}
          onEditFolder={folder => openFolderModal(folder.parentId, folder)}
          onDeleteFolder={folder => { setError(""); setRemovingFolder(folder); }} />}
        {!hasSomething && <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-200 px-4 py-10 text-center dark:border-neutral-800">
          <SearchIcon aria-hidden="true" className="size-8 text-slate-300 dark:text-neutral-600" />
          <p className="mt-2 text-sm font-medium text-slate-700 dark:text-neutral-200">No pipelines match these filters</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">Try another search term, folder, or state filter.</p>
          <button type="button" className={`${btnSecondary} mt-4`} onClick={() => { setQuery(""); setFilter("all"); }}>Clear filters</button>
        </div>}
      </>}
    </div>
    {creating !== null && <Modal title="New pipeline" description="Set up its name, folder and appearance. You can enable it now or after building the flow." width="max-w-lg"
      onClose={() => { if (!busy) { setCreating(null); setError(""); } }}
      footer={<><button type="button" className={btnSecondary} disabled={busy} onClick={() => { setCreating(null); setError(""); }}>Cancel</button>
        <button type="button" className={btnPrimary} disabled={busy || !name.trim()} onClick={() => void create()}>{busy ? "Creating…" : "Create pipeline"}</button></>}>
      <div className="space-y-4 text-sm">
        <label className="block">Name
          <input className={`${inputCls} mt-1`} autoFocus placeholder="Release checks" required maxLength={120}
            value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void create(); }} />
        </label>
        <div>Icon & color
          <div className="mt-1">
            <StatusStylePicker name={newIcon} color={newColor} disabled={busy} label="Choose pipeline icon and color"
              onChange={({ icon: nextIcon, color: nextColor }) => {
                if (nextIcon !== undefined) setNewIcon(nextIcon);
                if (nextColor !== undefined) setNewColor(nextColor);
              }} />
          </div>
        </div>
        <label className="block">Folder
          <Select className="mt-1" label="Folder" value={createFolderId} onChange={setCreateFolderId}
            options={[
              { value: "", label: "Root (no folder)" },
              ...folderOptions(folderList).map(option => ({ value: option.id, label: option.label })),
            ]} />
        </label>
        <div className="flex items-center justify-between gap-4 rounded-lg border border-slate-200/80 bg-slate-50/55 px-3 py-2.5 dark:border-neutral-800 dark:bg-neutral-950/25">
          <div className="min-w-0">
            <p className="font-medium">Pipeline state</p>
            <p id="new-pipeline-state-help" className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">{stateHelp[newState]}</p>
          </div>
          <PipelineStateToggle state={newState} disabled={busy} onChange={setNewState} describedBy="new-pipeline-state-help" />
        </div>
        {error && <Alert variant="error">{error}</Alert>}
      </div>
    </Modal>}
    {folderModal !== null && <FolderModal key={folderModal.folder?.id ?? `new:${folderModal.parentId ?? ""}`}
      folder={folderModal.folder} parentId={folderModal.parentId} folders={folderList} busy={busy} error={error}
      onClose={() => { if (!busy) { setFolderModal(null); setError(""); } }}
      onSave={input => void saveFolder(input)} />}
    {moving !== null && <MovePipelineModal pipeline={moving} folders={folderList} busy={busy} error={error}
      onClose={() => { if (!busy) { setMoving(null); setError(""); } }}
      onMove={folderId => void movePipeline(moving, folderId)} />}
    {removingFolder !== null && <Modal title={`Delete folder “${removingFolder.name}”?`}
      description="Its pipelines and subfolders are moved up one level — no pipelines are deleted."
      onClose={() => { if (!busy) { setRemovingFolder(null); setError(""); } }}
      footer={<><button type="button" className={btnSecondary} disabled={busy} onClick={() => { setRemovingFolder(null); setError(""); }}>Cancel</button>
        <button type="button" className={btnDanger} disabled={busy} onClick={() => void removeFolder(removingFolder)}>{busy ? "Deleting…" : "Delete folder"}</button></>}>
      <p>Pipelines and nested folders inside “{removingFolder.name}” move to the {removingFolder.parentId === null ? "root level" : "parent folder"}.</p>
      {error && <Alert variant="error">{error}</Alert>}
    </Modal>}
    {removing !== null && <Modal title={`Delete ${removing.name}?`} onClose={() => { if (!busy) { setRemoving(null); setError(""); } }}
      footer={<><button type="button" className={btnSecondary} disabled={busy} onClick={() => { setRemoving(null); setError(""); }}>Cancel</button>
        <button type="button" className={btnDanger} disabled={busy} onClick={() => void mutate(async () => {
          await api.remove(removing.id, removing.revision); setRemoving(null); list.reload();
        })}>Delete pipeline</button></>}>
      <p>This deletes the graph and its run history. This cannot be undone.</p>
      {error && <Alert variant="error">{error}</Alert>}
    </Modal>}
    {drag !== null && dragPointer && createPortal(
      <div className="pointer-events-none fixed z-[90] max-w-64 -translate-x-1/2 -translate-y-1/2 rotate-1 rounded-lg border border-indigo-300 bg-white/95 px-3 py-2 text-sm text-slate-900 shadow-xl shadow-indigo-950/10 ring-2 ring-indigo-500/15 backdrop-blur-sm dark:border-indigo-500/60 dark:bg-neutral-900/95 dark:text-neutral-100 dark:shadow-black/50"
        style={{ left: dragPointer.x, top: dragPointer.y }}>
        <p className="truncate font-semibold">{drag.kind === "pipeline" ? drag.item.name : drag.folder.name}</p>
        <p className="truncate text-xs text-slate-500 dark:text-neutral-400">
          {rootDropOver ? "Move to root" : dragOver !== null ? "Move into folder" : rowDrop !== null ? "Reorder" : drag.kind === "folder" ? "Drag to move folder" : "Drag to move"}
        </p>
      </div>,
      document.body,
    )}
    {drag !== null && createPortal(
      <div data-pipeline-root-drop
        className={`pointer-events-auto fixed inset-x-4 bottom-4 z-[85] flex h-14 items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 text-sm font-medium shadow-lg backdrop-blur transition-colors duration-150 ${
          rootDropOver
            ? "border-indigo-400 bg-indigo-50/95 text-indigo-700 ring-2 ring-indigo-400/20 dark:border-indigo-400 dark:bg-indigo-500/15 dark:text-indigo-200"
            : "border-slate-300 bg-white/95 text-slate-500 dark:border-neutral-700 dark:bg-neutral-900/95 dark:text-neutral-400"
        }`}>
        <FolderOpenIcon aria-hidden="true" className="size-4 shrink-0" />
        Drop here to move to root
      </div>,
      document.body,
    )}
  </>;
}

function PipelineBrowser({ roots, pipelines, statsById, foldersById, openPath, canWrite, collapsed, toggleFolder,
  draggingId, draggingFolderId, dragOver, favoriteBusyId, isFiltering, onDragStart, onFolderDragStart, rowDrop,
  onFavorite, onMove, onDelete, onCreateInFolder, onNewSubfolder, onEditFolder, onDeleteFolder }: {
  roots: FolderNode[]; pipelines: PipelineSummary[]; statsById: Map<string, FolderStats>;
  foldersById: Map<string, PipelineFolder>;
  openPath: (id: string) => string; canWrite: boolean; collapsed: Set<string>; toggleFolder: (id: string) => void;
  draggingId: string | null; draggingFolderId: string | null; dragOver: string | null; favoriteBusyId: string | null;
  isFiltering: boolean;
  onDragStart: (item: PipelineSummary, event: ReactPointerEvent) => void;
  onFolderDragStart: (folder: PipelineFolder, event: ReactPointerEvent) => void;
  rowDrop: RowDrop | null;
  onFavorite: (item: PipelineSummary) => void;
  onMove: (item: PipelineSummary) => void;
  onDelete: (item: PipelineSummary) => void;
  onCreateInFolder: (folderId: string | null) => void;
  onNewSubfolder: (folderId: string) => void;
  onEditFolder: (folder: PipelineFolder) => void;
  onDeleteFolder: (folder: PipelineFolder) => void;
}) {
  const byFolder = new Map<string, PipelineSummary[]>();
  const rootItems: PipelineSummary[] = [];
  for (const item of pipelines) {
    if (item.folderId !== null && foldersById.has(item.folderId)) {
      const bucket = byFolder.get(item.folderId) ?? [];
      bucket.push(item);
      byFolder.set(item.folderId, bucket);
    } else rootItems.push(item);
  }
  const favorites = isFiltering ? [] : pipelines.filter(item => item.favorite);
  const row = (item: PipelineSummary, slot: string) => <PipelineCardRow key={slot} slot={slot} item={item}
    openPath={openPath} canWrite={canWrite} dragging={draggingId === item.id} favoriteBusy={favoriteBusyId === item.id}
    dropPosition={rowDrop?.targetSlot === slot && rowDrop.targetId === item.id ? rowDrop.position : null}
    onDragStart={onDragStart} onFavorite={onFavorite} onMove={onMove} onDelete={onDelete} />;

  const group = "rounded-xl border border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-900";
  const rows = "divide-y divide-slate-100 dark:divide-neutral-800";
  function renderFolder(node: FolderNode, depth: number): ReactNode {
    const stats = statsById.get(node.id) ?? emptyFolderStats();
    if (isFiltering && !stats.total) return null;
    const expanded = !collapsed.has(node.id);
    const colors = FOLDER_COLOR_STYLES[node.color] ?? FOLDER_COLOR_STYLES.indigo;
    const direct = byFolder.get(node.id) ?? [];
    const children = node.children.filter(child => !isFiltering || statsById.get(child.id)?.total);
    const latest = stats.latest;
    const status = latest === null ? undefined : RUN_STATUS[latest.status];
    const summary = [`${stats.total} pipeline${stats.total === 1 ? "" : "s"}`,
      `${stats.enabled} enabled`, `${stats.disabled} disabled`,
      `${stats.failed} failed`, `${stats.neverRun} never run`].join(", ");
    return <section key={node.id} data-folder-drop={node.id}
      className={`${group} transition-opacity ${draggingFolderId === node.id ? "opacity-45" : ""}`}>
      <div
        className={`flex items-center gap-1 px-2 @xl:px-3 ${colors.panel} ${expanded ? "rounded-t-xl border-b" : "rounded-xl"}
          ${dragOver === node.id && (draggingId !== null || draggingFolderId !== null) ? "ring-2 ring-indigo-500 ring-inset" : ""}`}>
        {canWrite && <button type="button" aria-label={`Drag folder ${node.name}`} title="Drag to move folder"
          onPointerDown={event => { event.stopPropagation(); onFolderDragStart(node, event); }}
          className="hidden size-6 shrink-0 cursor-grab touch-none place-items-center rounded-md text-slate-400 transition-colors hover:bg-white/70 hover:text-slate-600 active:cursor-grabbing @xl:inline-flex dark:text-neutral-500 dark:hover:bg-white/10 dark:hover:text-neutral-300">
          <GripIcon aria-hidden="true" className="size-4" />
        </button>}
        <button type="button" aria-label={`${expanded ? "Collapse" : "Expand"} ${node.name}`} aria-expanded={expanded}
          className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md text-left text-slate-500 hover:text-indigo-600 dark:text-neutral-400 dark:hover:text-indigo-300"
          onClick={() => toggleFolder(node.id)}>
          {expanded ? <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" /> : <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0" />}
          <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-md ${colors.chip}`}><FolderGlyph value={node.icon} /></span>
          <span className="truncate text-sm font-semibold text-slate-900 dark:text-neutral-100" title={node.name}>{node.name}</span>
          <span title={summary} className="shrink-0 rounded-md bg-black/5 px-1.5 text-xs font-medium leading-5 tabular-nums text-slate-600 dark:bg-white/5 dark:text-neutral-300">{stats.total}</span>
          {node.description && <span title={node.description} className="hidden max-w-[40%] truncate text-xs @xl:inline">{node.description}</span>}
        </button>
        {!expanded && <div className="mr-2 flex items-center gap-3 text-xs text-slate-500 dark:text-neutral-400">
          {stats.failed > 0 && <span className="font-medium text-red-600 dark:text-red-400">{stats.failed} failed</span>}
          {stats.neverRun > 0 && <span className="hidden @2xl:inline">{stats.neverRun} never run</span>}
          {latest && status && <span className="hidden items-center gap-2 @lg:flex" title={`Latest run: #${latest.number} (${status.label})`}>
            <status.icon aria-hidden="true" className={`size-4 ${runStatusIconCls(status)}`} />
            <span>{status.label}</span><span>{formatRelative(latest.createdAt)}</span>
          </span>}
        </div>}
        {canWrite && <RowActions label={`Folder actions for ${node.name}`} actions={[
          { label: "New pipeline", icon: PlusIcon, run: () => onCreateInFolder(node.id) },
          { label: "New subfolder", icon: FolderPlusIcon, run: () => onNewSubfolder(node.id) },
          { label: "Edit folder", icon: RenameIcon, run: () => onEditFolder(node) },
          { label: "Delete folder", icon: TrashIcon, danger: true, run: () => onDeleteFolder(node) },
        ]} />}
      </div>
      {expanded && <div className={rows}>
        {direct.map(item => row(item, `folder:${node.id}:${item.id}`))}
      </div>}
      {expanded && children.length > 0 && <div className="space-y-2 px-1 pb-2 pt-1 @xl:px-2">{children.map(child => renderFolder(child, depth + 1))}</div>}
      {expanded && !direct.length && !children.length && <div className="px-10 py-3 text-sm text-slate-500 dark:text-neutral-400">
        No pipelines in this folder yet.
      </div>}
    </section>;
  }

  return <div className="space-y-3">
    {favorites.length > 0 && <section className={`${group} ${rows}`}>
      <div className="flex min-h-11 items-center gap-2 rounded-t-xl bg-amber-50/60 px-3 dark:bg-amber-500/[0.05]">
        <StarIcon aria-hidden="true" className="size-4 fill-amber-400 text-amber-500" />
        <h2 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Favorites</h2>
      </div>
      {favorites.map(item => row(item, `fav:${item.id}`))}
    </section>}
    {roots.map(node => renderFolder(node, 0))}
    {rootItems.length > 0 && <div className={`${group} ${rows}`}>
      {rootItems.map(item => row(item, `root:${item.id}`))}
    </div>}
  </div>;
}

function PipelineCardRow({ item, slot, openPath, canWrite, dragging, favoriteBusy, dropPosition,
  onDragStart, onFavorite, onMove, onDelete }: {
  item: PipelineSummary; slot: string; openPath: (id: string) => string; canWrite: boolean; dragging: boolean; favoriteBusy: boolean;
  dropPosition: "before" | "after" | null;
  onDragStart: (item: PipelineSummary, event: ReactPointerEvent) => void;
  onFavorite: (item: PipelineSummary) => void; onMove: (item: PipelineSummary) => void; onDelete: (item: PipelineSummary) => void;
}) {
  const run = item.latestRun ?? null;
  const status = run === null ? undefined : RUN_STATUS[run.status];
  const took = run === null ? undefined : runDuration(run);
  const state = PIPELINE_STATE[item.state];
  return <div
    data-pipeline-slot={slot} data-pipeline-id={item.id} data-pipeline-folder={item.folderId ?? ""}
    title={canWrite ? "Click to open. Drag the handle to reorder or move to a folder." : `Open ${item.name}`}
    onClick={event => {
      if ((event.target as HTMLElement).closest("a, button")) return;
      navigate(openPath(item.id));
    }}
    className={`group relative grid min-h-12 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 px-2 py-2 text-xs text-slate-500 transition-colors first:rounded-t-xl last:rounded-b-xl hover:bg-slate-50 dark:text-neutral-400 dark:hover:bg-neutral-800/60
      @xl:px-3 @3xl:grid-cols-[minmax(0,1fr)_17rem_auto] @5xl:grid-cols-[minmax(0,1fr)_23rem_auto]
      ${dragging ? "opacity-40" : ""}`}>
    {dropPosition && <span aria-hidden="true" className={`pointer-events-none absolute inset-x-2 z-10 h-0.5 rounded-full bg-indigo-500 shadow-[0_0_0_2px_rgba(99,102,241,0.18)] ${dropPosition === "before" ? "top-0" : "bottom-0"}`} />}
    <div className="flex min-w-0 items-center gap-2">
      {canWrite && <button type="button" aria-label={`Drag ${item.name}`} title="Drag to reorder or move to a folder"
        onPointerDown={event => onDragStart(item, event)}
        className="hidden size-6 shrink-0 cursor-grab touch-none place-items-center rounded-md text-slate-300 transition-colors hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing @xl:inline-flex dark:text-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-300">
        <GripIcon aria-hidden="true" className="size-4" />
      </button>}
      <span role="img" aria-label={`${state.label} pipeline`} title={state.label}
        className={`relative grid size-6 shrink-0 place-items-center rounded-md ${statusChipClass(item.color)}`}>
        <StatusIcon name={item.icon} color={item.color} className="size-3.5" />
        <span aria-hidden="true" className={`absolute -bottom-0.5 -right-0.5 size-2 rounded-full ring-2 ring-white dark:ring-neutral-900 ${item.state === "enabled" ? "bg-emerald-500" : "bg-red-500"}`} />
      </span>
      <Link to={openPath(item.id)} draggable={false} title={`${item.name} (revision ${item.revision})`}
        className="truncate text-sm font-medium text-slate-900 hover:underline group-hover:text-indigo-700 dark:text-neutral-100 dark:group-hover:text-indigo-300">{item.name}</Link>
      <span className="hidden shrink-0 @5xl:inline">rev {item.revision}</span>
    </div>
    <div className="col-span-2 ml-6 min-w-0 @xl:ml-12 @3xl:col-span-1 @3xl:ml-0">
      {run && status
        ? <Link to={`${openPath(item.id)}/runs/${encodeURIComponent(run.id)}`} draggable={false}
            title={`Run #${run.number} — ${new Date(run.createdAt).toLocaleString()}${took ? `, ${took}` : ""}`}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums hover:underline @3xl:grid @3xl:grid-cols-[6rem_4.5rem_1fr] @5xl:grid-cols-[6rem_4.5rem_5rem_1fr]">
            <span className={`inline-flex items-center gap-1.5 font-medium ${status.cls}`}>
              <status.icon aria-hidden="true" className={`size-4 ${runStatusIconCls(status)}`} />{status.label}
            </span>
            <span className="hidden @sm:inline">Run #{run.number}</span>
            <time dateTime={run.createdAt}>{formatRelative(run.createdAt)}</time>
            <span className="hidden @5xl:inline">{took}</span>
          </Link>
        : <span>Never run</span>}
    </div>
    <div className="col-start-2 row-start-1 flex items-center @3xl:col-start-auto @3xl:row-start-auto">
      {canWrite && <>
        <button type="button" disabled={favoriteBusy} aria-label={item.favorite ? `Unpin ${item.name}` : `Pin ${item.name}`}
          aria-pressed={item.favorite} title={item.favorite ? "Unpin from favorites" : "Pin to favorites"}
          className={`grid size-8 cursor-pointer place-items-center rounded-md transition-colors hover:bg-amber-500/10 hover:text-amber-500 disabled:opacity-50 pointer-coarse:size-11 ${item.favorite ? "text-amber-500" : ""}`}
          onClick={() => onFavorite(item)}>
          <StarIcon aria-hidden="true" className={`size-4 ${item.favorite ? "fill-amber-400" : ""}`} />
        </button>
        <RowActions label={`Pipeline actions for ${item.name}`} actions={[
          { label: "Move to folder", icon: FolderIcon, run: () => onMove(item) },
          { label: "Delete pipeline", icon: TrashIcon, danger: true, run: () => onDelete(item) },
        ]} />
      </>}
    </div>
  </div>;
}

function FolderModal({ folder, parentId, folders, busy, error, onClose, onSave }: {
  folder?: PipelineFolder | undefined; parentId: string | null; folders: PipelineFolder[]; busy: boolean; error: string;
  onClose: () => void; onSave: (input: { name: string; parentId: string | null; description: string; color: PipelineFolderColor; icon: string }) => void;
}) {
  const [name, setName] = useState(folder?.name ?? "");
  const [selectedParent, setSelectedParent] = useState(folder !== undefined ? folder.parentId ?? "" : parentId ?? "");
  const [description, setDescription] = useState(folder?.description ?? "");
  const [color, setColor] = useState<PipelineFolderColor>(folder?.color ?? "indigo");
  const [icon, setIcon] = useState(folder?.icon ?? "📁");
  const options = folderOptions(folders, folder?.id);
  const valid = name.trim() !== "";
  function save() {
    if (!valid) return;
    onSave({
      name: name.trim(), parentId: selectedParent === "" ? null : selectedParent,
      description: description.trim(), color, icon,
    });
  }
  const styles = FOLDER_COLOR_STYLES[color] ?? FOLDER_COLOR_STYLES.indigo;
  const parentName = selectedParent === "" ? "Top level" : folders.find(entry => entry.id === selectedParent)?.name ?? "Top level";
  return <Modal title={folder === undefined ? "New folder" : "Edit folder"}
    description="Folders organize pipelines. Nest them to build a structure that scales."
    onClose={() => { if (!busy) onClose(); }} width="max-w-xl"
    footer={<><button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className={btnPrimary} disabled={busy || !valid} onClick={save}>{busy ? "Saving…" : folder === undefined ? "Create folder" : "Save folder"}</button></>}>
    <div className="space-y-4">
      <div className={`rounded-2xl border p-2.5 ${styles.panel}`}>
        <div className="flex items-center gap-3 rounded-xl border border-slate-200/90 bg-white/90 px-3 py-2.5 shadow-sm dark:border-neutral-700/80 dark:bg-neutral-900/90">
          <span className={`grid size-10 shrink-0 place-items-center rounded-xl text-xl ring-1 ring-inset ${styles.chip}`} aria-hidden="true"><FolderGlyph value={icon} /></span>
          <div className="min-w-0 flex-1">
            <p className={`truncate text-sm font-semibold ${name.trim() === "" ? "text-slate-400 dark:text-neutral-500" : "text-slate-900 dark:text-neutral-100"}`}>
              {name.trim() || "Folder name"}
            </p>
            <p className="truncate text-xs text-slate-500 dark:text-neutral-400">
              {description.trim() || (selectedParent === "" ? "At project root" : `Inside ${parentName}`)}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">
            Preview
          </span>
        </div>
      </div>

      <div className="space-y-3">
        <label className="block text-sm font-medium text-slate-700 dark:text-neutral-300">Name
          <input autoFocus className={`${inputCls} mt-1.5`} maxLength={80} autoComplete="off"
            placeholder="e.g. Requirements & planning" value={name}
            onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === "Enter") save(); }} />
          <span className="mt-1 block text-xs font-normal text-slate-400 dark:text-neutral-500">
            Shown in the folder header and used when searching pipelines.
          </span>
        </label>
        <div className="text-sm font-medium text-slate-700 dark:text-neutral-300">Description <span className="font-normal text-slate-400 dark:text-neutral-500">(optional)</span>
          <div className="mt-1.5"><MarkdownEditor label="Description" limit={300}
            placeholder="What belongs in this folder?" body={description} onChange={setDescription} /></div>
        </div>
        <label className="block text-sm font-medium text-slate-700 dark:text-neutral-300">Parent folder
          <Select className="mt-1.5" label="Parent folder" value={selectedParent} onChange={setSelectedParent}
            options={[
              { value: "", label: "Top level (project root)" },
              ...options.map(option => ({ value: option.id, label: option.label })),
            ]} />
          <span className="mt-1 block text-xs font-normal text-slate-400 dark:text-neutral-500">
            Nest this folder inside another folder, or keep it at the root.
          </span>
        </label>
      </div>

      <div className="rounded-xl border border-slate-200 p-4 dark:border-neutral-700/80">
        <p className="text-sm font-medium text-slate-700 dark:text-neutral-300">Appearance</p>
        <div className="mt-3 grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div>
            <span className="block text-xs font-medium text-slate-500 dark:text-neutral-400">Color</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {pipelineFolderColors.map(option => <button key={option} type="button" aria-label={`Color ${option}`}
                aria-pressed={color === option} title={option[0]!.toUpperCase() + option.slice(1)}
                className={`grid size-8 cursor-pointer place-items-center rounded-full ring-2 ring-offset-2 transition-transform hover:scale-105 dark:ring-offset-neutral-900 ${
                  FOLDER_COLOR_STYLES[option].swatch} ${color === option ? "ring-slate-900 dark:ring-white" : "ring-transparent"}`}
                onClick={() => setColor(option)}>
                {color === option && <CheckIcon aria-hidden="true" className="size-4 text-white" />}
              </button>)}
            </div>
          </div>
          <div>
            <span className="block text-xs font-medium text-slate-500 dark:text-neutral-400">Icon</span>
            <div className="mt-2 grid grid-cols-6 gap-1.5">
              {pipelineFolderIconChoices.map(choice => <button key={choice} type="button" aria-label={`Icon ${choice}`}
                aria-pressed={icon === choice}
                className={`grid size-8 cursor-pointer place-items-center rounded-lg border text-base transition-colors ${
                  icon === choice
                    ? "border-indigo-400 bg-indigo-50 ring-2 ring-indigo-500/20 dark:border-indigo-500/60 dark:bg-indigo-500/15"
                    : "border-slate-200 hover:bg-slate-50 dark:border-neutral-700 dark:hover:bg-neutral-800"}`}
                onClick={() => setIcon(choice)}><FolderGlyph value={choice} /></button>)}
            </div>
          </div>
        </div>
      </div>
      {error !== "" && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}

function MovePipelineModal({ pipeline, folders, busy, error, onClose, onMove }: {
  pipeline: PipelineSummary; folders: PipelineFolder[]; busy: boolean; error: string;
  onClose: () => void; onMove: (folderId: string | null) => void;
}) {
  const [folderId, setFolderId] = useState(pipeline.folderId ?? "");
  const options = folderOptions(folders);
  const unchanged = (pipeline.folderId ?? "") === folderId;
  return <Modal title={`Move ${pipeline.name}`} description="Choose a folder for this pipeline. Pinned pipelines stay in Favorites."
    onClose={() => { if (!busy) onClose(); }} width="max-w-md"
    footer={<><button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className={btnPrimary} disabled={busy || unchanged}
        onClick={() => onMove(folderId === "" ? null : folderId)}>{busy ? "Moving…" : "Move pipeline"}</button></>}>
    <label className="block text-sm">Folder
      <Select className="mt-1" label="Folder" value={folderId} onChange={setFolderId}
        options={[
          { value: "", label: "Root (no folder)" },
          ...options.map(option => ({ value: option.id, label: option.label })),
        ]} />
    </label>
    {options.length === 0 && <p className="mt-2 text-xs text-slate-500 dark:text-neutral-400">No folders yet. Create one from the Pipelines page first.</p>}
    {error !== "" && <Alert variant="error" className="mt-3">{error}</Alert>}
  </Modal>;
}

function PipelineDetail({ api, client, id, ctx, org, project, listPath, tab, runId, runTab }: {
  api: Api; client: FlowistryClient; id: string; ctx: AuthContext; org: Organization; project: Project; listPath: string;
  tab: PipelineTab; runId: string | undefined; runTab?: RunTab | undefined;
}) {
  const pipeline = useResource(() => api.get(id), [api, id]);
  const [settingsTab, setSettingsTab] = useState<PipelineSettingsTab>("general");
  useEffect(() => { setSettingsTab("general"); }, [id]);
  if (pipeline.error) return <div className="space-y-3 p-6"><Link to={listPath}>← Pipelines</Link><Alert variant="error">{pipeline.error}</Alert></div>;
  if (!pipeline.data) return <Loading label="Opening pipeline…" />;
  // Run review has its own sidebar: Overview, Flow and Log pages for that specific run.
  if (runId !== undefined) return <RunDetail api={api} client={client} pipeline={pipeline.data} ctx={ctx} org={org} project={project}
    listPath={listPath} runId={runId} runTab={runTab ?? "overview"} />;
  return <div className="flex min-h-[calc(100dvh-3rem)]">
    <PipelineRail org={org} project={project} pipeline={pipeline.data} tab={tab} listPath={listPath} />
    <div className="min-w-0 flex-1">
      {tab === "flow" && <Editor key={`${id}:${pipeline.data.revision}`} api={api} client={client} initial={pipeline.data} ctx={ctx} org={org} project={project} onSaved={pipeline.reload} />}
      {tab === "runs" && <Runs api={api} client={client} pipeline={pipeline.data} ctx={ctx} org={org} project={project} listPath={listPath} />}
      {tab === "settings" && <PipelineSettings key={`${id}:${pipeline.data.revision}`} api={api} pipeline={pipeline.data} ctx={ctx} org={org} project={project} listPath={listPath}
        tab={settingsTab} onTabChange={setSettingsTab} onSaved={pipeline.reload} />}
    </div>
  </div>;
}

/** Second-level sidebar for one pipeline: Flow, Runs, Settings. */
function PipelineRail({ org, project, pipeline, tab, listPath }: {
  org: Organization; project: Project; pipeline: Pipeline; tab: PipelineTab; listPath: string;
}) {
  const items: { key: PipelineTab; label: string; to: string; icon: typeof PipelineIcon }[] = [
    { key: "flow", label: "Flow edit", to: paths.pipeline(org.slug, project.productSlug, project.slug, pipeline.id), icon: PipelineIcon },
    { key: "runs", label: "Runs", to: paths.pipelineRuns(org.slug, project.productSlug, project.slug, pipeline.id), icon: HistoryIcon },
    { key: "settings", label: "Settings", to: paths.pipelineSettings(org.slug, project.productSlug, project.slug, pipeline.id), icon: SettingsIcon },
  ];
  return <aside className="w-44 shrink-0 border-r border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
    <div className="px-4 pb-1 pt-4">
      <Link to={listPath} className="inline-flex items-center gap-1 text-xs text-slate-400 transition-colors hover:text-indigo-600 dark:text-neutral-500 dark:hover:text-indigo-400">
        <ArrowLeftIcon className="h-3.5 w-3.5" />
        Pipelines
      </Link>
      <p className="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-neutral-100" title={pipeline.name}>{pipeline.name}</p>
      <p className="text-xs text-slate-500 dark:text-neutral-400">{PIPELINE_STATE[pipeline.state].label}</p>
    </div>
    <nav className="mt-3 flex flex-col gap-1 px-2" aria-label="Pipeline">
      {items.map(item => {
        const isActive = item.key === tab;
        const ItemIcon = item.icon;
        return <Link key={item.key} to={item.to} aria-current={isActive ? "page" : undefined}
          className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors ${
            isActive
              ? "bg-indigo-50 dark:bg-indigo-500/15 font-medium text-indigo-700 dark:text-indigo-300"
              : "text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 hover:text-slate-900 dark:hover:text-neutral-100"}`}>
          <ItemIcon className={`h-[18px] w-[18px] ${isActive ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400 dark:text-neutral-500"}`} />
          {item.label}
        </Link>;
      })}
    </nav>
  </aside>;
}

const presetFieldLabelCls = "block text-[13px] font-medium text-slate-700 dark:text-neutral-200";
const presetFieldHelpCls = "mt-1.5 block text-[11px] leading-4 text-slate-500 dark:text-neutral-400";

function pipelineToolDefaultName(base: string, existing: readonly PipelineToolPreset[]): string {
  const slug = base.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  let stem = `pipeline_${slug || "tool"}`.replace(/_+/g, "_").replace(/^_+|_+$/g, "");
  if (!PIPELINE_TOOL_NAME_RE.test(stem)) stem = "pipeline_tool";
  stem = stem.slice(0, 64);
  let name = stem;
  let suffix = 2;
  while (existing.some(preset => preset.name === name)) {
    const tail = `_${suffix++}`;
    name = `${stem.slice(0, 64 - tail.length)}${tail}`;
  }
  return name;
}

function pipelineToolPresetProblem(presets: readonly PipelineToolPreset[], inputNodeIds: ReadonlySet<string>): string | null {
  const names = new Set<string>();
  for (const preset of presets) {
    const name = preset.name.trim();
    if (!PIPELINE_TOOL_NAME_RE.test(name))
      return "Tool names must be 3–64 lowercase letters, digits or underscores and start with a letter.";
    if (names.has(name)) return `Tool name “${name}” is used by another preset of this pipeline.`;
    names.add(name);
    if (toolDefinitions.some(tool => tool.name === name)) return `Tool name “${name}” is reserved by a built-in tool.`;
    if (!inputNodeIds.has(preset.inputNodeId)) return `Choose a Pipeline input node for tool “${name}”.`;
    if (preset.description.trim() === "") return `Add a description for tool “${name}”.`;
    if (preset.description.length > PIPELINE_TOOL_DESCRIPTION_LIMIT)
      return `Description for tool “${name}” is limited to ${PIPELINE_TOOL_DESCRIPTION_LIMIT} characters.`;
  }
  return null;
}

function pipelineToolPresetDraftProblem(
  draft: PipelineToolPreset,
  presets: readonly PipelineToolPreset[],
  inputNodeIds: ReadonlySet<string>,
): string | null {
  const name = draft.name.trim();
  if (!PIPELINE_TOOL_NAME_RE.test(name))
    return "Tool names must be 3–64 lowercase letters, digits or underscores and start with a letter.";
  if (presets.some(preset => preset.id !== draft.id && preset.name.trim() === name))
    return `Tool name “${name}” is used by another preset of this pipeline.`;
  if (toolDefinitions.some(tool => tool.name === name))
    return `Tool name “${name}” is reserved by a built-in tool.`;
  if (!inputNodeIds.has(draft.inputNodeId))
    return "Choose a Pipeline input node so the tool knows where to start.";
  if (draft.description.trim() === "")
    return "Add a description so the Agent knows when to use this tool.";
  if (draft.description.length > PIPELINE_TOOL_DESCRIPTION_LIMIT)
    return `Description is limited to ${PIPELINE_TOOL_DESCRIPTION_LIMIT} characters.`;
  return null;
}

const presetSignature = (preset: PipelineToolPreset) => [
  preset.id, pipelineToolIcon(preset.icon), preset.name.trim(), preset.description.trim(), preset.inputNodeId,
];

function PipelineSettings({ api, pipeline, ctx, org, project, listPath, tab, onTabChange, onSaved }: {
  api: Api; pipeline: Pipeline; ctx: AuthContext; org: Organization; project: Project; listPath: string;
  tab: PipelineSettingsTab; onTabChange: (tab: PipelineSettingsTab) => void; onSaved: () => void;
}) {
  const canWrite = grants(ctx.permissions, "project:write");
  const [name, setName] = useState(pipeline.name);
  const [icon, setIcon] = useState<TicketStatusIcon>(pipeline.icon);
  const [color, setColor] = useState<TicketStatusColor>(pipeline.color);
  const [state, setState] = useState(pipeline.state);
  const [runRetention, setRunRetention] = useState(pipeline.runRetention.toString());
  const retentionNumber = runRetention.trim() === "" ? 0 : Number(runRetention);
  const retentionValid = Number.isInteger(retentionNumber) && retentionNumber >= 0 && retentionNumber <= PIPELINE_RUN_RETENTION_MAX;
  const [toolPresets, setToolPresets] = useState<PipelineToolPreset[]>(() =>
    (pipeline.toolPresets ?? []).map(preset => ({ ...preset, icon: pipelineToolIcon(preset.icon) })));
  const [presetModal, setPresetModal] = useState<{ preset: PipelineToolPreset; isNew: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  const inputNodes = useMemo(() => manualInputNodes(pipeline.graph), [pipeline.graph]);
  const inputNodeIds = useMemo(() => new Set(inputNodes.map(node => node.id)), [inputNodes]);
  const duplicateInputLabels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of inputNodes) counts.set(node.label, (counts.get(node.label) ?? 0) + 1);
    return new Set([...counts].filter(([, count]) => count > 1).map(([label]) => label));
  }, [inputNodes]);
  const savedPresets = useMemo(() => JSON.stringify((pipeline.toolPresets ?? []).map(preset => presetSignature({
    ...preset, icon: pipelineToolIcon(preset.icon),
  }))), [pipeline.toolPresets]);
  const currentPresets = JSON.stringify(toolPresets.map(preset => presetSignature({
    ...preset, icon: pipelineToolIcon(preset.icon),
  })));
  const presetProblem = useMemo(() => pipelineToolPresetProblem(toolPresets, inputNodeIds), [toolPresets, inputNodeIds]);
  const generalDirty = name.trim() !== "" && (name.trim() !== pipeline.name || state !== pipeline.state
    || icon !== pipeline.icon || color !== pipeline.color || retentionNumber !== pipeline.runRetention);
  const presetsDirty = currentPresets !== savedPresets;

  function openNewPreset() {
    setPresetModal({
      isNew: true,
      preset: {
        id: crypto.randomUUID(), icon: PIPELINE_TOOL_DEFAULT_ICON,
        name: pipelineToolDefaultName(pipeline.name, toolPresets),
        description: "", inputNodeId: inputNodes[0]?.id ?? "",
      },
    });
  }

  function applyPreset(next: PipelineToolPreset) {
    setToolPresets(current => presetModal?.isNew
      ? [...current, next]
      : current.map(preset => preset.id === next.id ? next : preset));
    setPresetModal(null);
  }

  function removePreset(id: string) {
    setToolPresets(current => current.filter(preset => preset.id !== id));
    setPresetModal(null);
  }

  async function saveGeneral() {
    setBusy(true); setError("");
    try {
      await api.update(pipeline.id, {
        name: name.trim(), revision: pipeline.revision, icon, color, runRetention: retentionNumber,
        ...(state !== pipeline.state ? { state } : {}),
      });
      onSaved();
    }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  async function savePresets() {
    setBusy(true); setError("");
    try {
      await api.update(pipeline.id, {
        revision: pipeline.revision,
        toolPresets: toolPresets.map(preset => ({
          id: preset.id, icon: pipelineToolIcon(preset.icon),
          name: preset.name.trim(), description: preset.description.trim(), inputNodeId: preset.inputNodeId,
        })),
      });
      onSaved();
    }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true); setError("");
    try { await api.remove(pipeline.id, pipeline.revision); navigate(listPath); }
    catch (err) { setError(apiErrorMessage(err)); setBusy(false); }
  }

  const tabs = [
    { id: "general" as const, label: "General", icon: SettingsIcon },
    { id: "tools" as const, label: "Tool presets", icon: WrenchIcon },
    { id: "danger" as const, label: "Danger zone", icon: WarningIcon },
  ];
  return <>
    <PageHeader icon={SettingsIcon}
      crumbs={[{ label: org.name, to: paths.org(org.slug) }, { label: project.productName, to: paths.product(org.slug, project.productSlug) },
    { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) },
        { label: "Pipelines", to: listPath }, { label: pipeline.name }]}
      title="Pipeline settings" subtitle={`Revision ${pipeline.revision} in ${project.name}`} />
    <nav aria-label="Pipeline settings sections" className="border-b border-slate-200 dark:border-neutral-800">
      <div className="flex gap-1 overflow-x-auto whitespace-nowrap px-4 sm:px-8">
        {tabs.map(entry => {
          const TabIcon = entry.icon;
          const active = tab === entry.id;
          return <button key={entry.id} type="button" aria-current={active ? "page" : undefined}
            onClick={() => onTabChange(entry.id)}
            className={`-mb-px flex cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
              active
                ? "border-indigo-500 text-indigo-600 dark:text-indigo-400"
                : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700 dark:text-neutral-400 dark:hover:border-neutral-600 dark:hover:text-neutral-200"}`}>
            <TabIcon aria-hidden="true" className="size-4" />{entry.label}
            {entry.id === "tools" && toolPresets.length > 0 && <span className={`rounded-full px-1.5 py-px text-[10px] tabular-nums ${
              active ? "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300" : "bg-slate-100 text-slate-500 dark:bg-neutral-800 dark:text-neutral-400"}`}>
              {toolPresets.length}</span>}
          </button>;
        })}
      </div>
    </nav>
    <div className="px-4 py-6 sm:px-8">
      {error !== "" && <div className="mb-4 max-w-4xl"><Alert variant="error">{error}</Alert></div>}
      {tab === "general" && <section className="max-w-2xl rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
        <h2 className="text-lg font-semibold">General</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">
          Rename the pipeline or pause its manual and automatic runs. Tool presets are managed separately and always stay available to Agents.
        </p>
        <div className="mt-4 space-y-3">
          <label className="block text-sm">Name
            <input className={`${inputCls} mt-1`} maxLength={120} disabled={!canWrite || busy} value={name}
               onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && generalDirty) void saveGeneral(); }} /></label>
          <div className="text-sm">Icon & color
            <div className="mt-1">
              <StatusStylePicker name={icon} color={color} disabled={!canWrite || busy} label="Choose pipeline icon and color"
                onChange={({ icon: nextIcon, color: nextColor }) => {
                  if (nextIcon !== undefined) setIcon(nextIcon);
                  if (nextColor !== undefined) setColor(nextColor);
                }} />
            </div>
          </div>
          <div className="rounded-lg border border-slate-200/80 bg-slate-50/55 px-3 py-2.5 text-sm dark:border-neutral-800 dark:bg-neutral-950/25">
            <div className="flex items-center justify-between gap-4">
              <span className="font-medium">Pipeline state</span>
              <PipelineStateToggle state={state} disabled={!canWrite || busy} onChange={setState} describedBy="pipeline-state-help" />
            </div>
            <p id="pipeline-state-help" className="mt-1.5 text-xs text-slate-600 dark:text-neutral-400">{stateHelp[state]}</p>
          </div>
          <div className="rounded-lg border border-slate-200/80 bg-slate-50/55 px-3 py-3 text-sm dark:border-neutral-800 dark:bg-neutral-950/25">
            <label className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-medium">Runs to keep</span>
              <input aria-label="Runs to keep" className={`${inputCls} h-9 w-32 tabular-nums`} type="number" min={0}
                max={PIPELINE_RUN_RETENTION_MAX} step={1} disabled={!canWrite || busy} value={runRetention}
                onChange={event => setRunRetention(event.target.value.replace(/[^\d]/g, ""))} />
            </label>
            <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-neutral-400">
              Keep only the newest runs; older finished runs and their artifacts and logs are deleted automatically.
              Set 0 to keep every run.
            </p>
            {!retentionValid && <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">
              Enter a whole number from 0 to {PIPELINE_RUN_RETENTION_MAX}.
            </p>}
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-500 dark:text-neutral-400">Revision</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">{pipeline.revision}</span>
          </div>
          {canWrite && <div className="flex justify-end pt-1">
            <button className={btnPrimary} disabled={!generalDirty || !retentionValid || busy} onClick={() => void saveGeneral()}>
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>}
        </div>
      </section>}
      {tab === "tools" && <section aria-labelledby="pipeline-tool-presets-title"
        className="max-w-4xl rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <h2 id="pipeline-tool-presets-title" className="text-lg font-semibold">Tool presets</h2>
              <span className="text-xs tabular-nums text-slate-400 dark:text-neutral-500">
                {toolPresets.length}/{PIPELINE_TOOL_PRESETS_LIMIT}
              </span>
            </div>
            <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-neutral-400">
              Expose this pipeline to Agents as callable tools. Presets are always enabled and stay available even while the pipeline is disabled; each starts at a Pipeline input node.
            </p>
          </div>
          {canWrite && <button type="button" className={btnSecondary}
            disabled={busy || toolPresets.length >= PIPELINE_TOOL_PRESETS_LIMIT || inputNodes.length === 0}
            onClick={openNewPreset}>
            <PlusIcon aria-hidden="true" className="size-4" />Add tool preset
          </button>}
        </div>
        {inputNodes.length === 0 && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          Add a Pipeline input node to the Flow before exposing this pipeline as a tool.
        </p>}
        {toolPresets.length === 0
          ? <div className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center dark:border-neutral-800">
              <span className="mx-auto grid size-10 place-items-center rounded-full bg-slate-100 text-slate-400 dark:bg-neutral-800 dark:text-neutral-500">
                <WrenchIcon aria-hidden="true" className="size-4" />
              </span>
              <p className="mt-2 text-sm font-medium text-slate-600 dark:text-neutral-300">No tool presets yet</p>
              <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-slate-500 dark:text-neutral-400">
                Add a preset to let Agents call this pipeline as a tool.
              </p>
            </div>
          : <ul className="mt-4 space-y-2">
              {toolPresets.map(preset => {
                const ToolIcon = iconFor(pipelineToolIcon(preset.icon));
                const displayName = preset.name.trim() || "New tool preset";
                const description = preset.description.trim();
                return <li key={preset.id}>
                  <div className="flex min-w-0 items-center gap-3 rounded-full border border-slate-200/85 bg-slate-50/60 py-1.5 pl-2 pr-1.5 transition-colors hover:border-slate-300 hover:bg-white dark:border-neutral-800 dark:bg-neutral-950/35 dark:hover:border-neutral-700 dark:hover:bg-neutral-900">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-indigo-600 text-white shadow-xs dark:bg-indigo-500">
                      <ToolIcon aria-hidden="true" className="size-4" />
                    </span>
                    <span title={displayName} className="min-w-0 max-w-[45%] shrink truncate font-mono text-xs font-medium text-slate-800 dark:text-neutral-100">
                      {displayName}</span>
                    <span title={description || "No description"} className={`min-w-0 flex-1 truncate text-xs ${
                      description === "" ? "italic text-slate-400 dark:text-neutral-500" : "text-slate-500 dark:text-neutral-400"}`}>
                      {description || "No description"}</span>
                    <button type="button" aria-label={`Edit tool preset ${displayName}`} disabled={!canWrite || busy}
                      onClick={() => setPresetModal({ preset, isNew: false })}
                      className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 shadow-xs transition-colors hover:border-indigo-300 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-indigo-500/60 dark:hover:text-indigo-300">
                      <EditIcon aria-hidden="true" className="size-3.5" />Edit
                    </button>
                  </div>
                </li>;
              })}
            </ul>}
        {presetProblem !== null && <p role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">{presetProblem}</p>}
        {canWrite && <div className="mt-4 flex justify-end">
          <button className={btnPrimary} disabled={!presetsDirty || busy || presetProblem !== null} onClick={() => void savePresets()}>
            {busy ? "Saving…" : "Save changes"}
          </button>
        </div>}
      </section>}
      {tab === "danger" && <section className="max-w-2xl rounded-xl border border-red-200 bg-red-50/50 p-5 dark:border-red-500/30 dark:bg-red-500/5">
        <h2 className="text-lg font-semibold text-red-700 dark:text-red-400">Delete this pipeline</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-neutral-300">
          Removes “{pipeline.name}” and its run history. This cannot be undone.
        </p>
        {canWrite && <button className={`${btnDanger} mt-4`} disabled={busy} onClick={() => setRemoving(true)}>
          <TrashIcon aria-hidden="true" className="size-4" />Delete pipeline
        </button>}
        {removing && <Modal title={`Delete “${pipeline.name}”?`} onClose={() => { if (!busy) setRemoving(false); }}
          footer={<><button className={btnSecondary} disabled={busy} onClick={() => setRemoving(false)}>Cancel</button>
            <button className={btnDanger} disabled={busy} onClick={() => void remove()}>{busy ? "Deleting…" : "Delete pipeline"}</button></>}>
          <p>The graph and all {""}runs of this pipeline are permanently removed.</p>
        </Modal>}
      </section>}
    </div>
    {presetModal !== null && <PipelineToolPresetModal
      key={`${presetModal.isNew ? "new" : "edit"}:${presetModal.preset.id}`}
      preset={presetModal.preset} isNew={presetModal.isNew} presets={toolPresets}
      inputNodes={inputNodes} inputNodeIds={inputNodeIds} duplicateInputLabels={duplicateInputLabels}
      canWrite={canWrite} onApply={applyPreset} onDelete={removePreset} onClose={() => setPresetModal(null)} />}
  </>;
}

function PipelineToolPresetModal({ preset, isNew, presets, inputNodes, inputNodeIds, duplicateInputLabels, canWrite, onApply, onDelete, onClose }: {
  preset: PipelineToolPreset; isNew: boolean; presets: readonly PipelineToolPreset[];
  inputNodes: readonly GraphNode[]; inputNodeIds: ReadonlySet<string>; duplicateInputLabels: ReadonlySet<string>;
  canWrite: boolean; onApply: (preset: PipelineToolPreset) => void; onDelete: (id: string) => void; onClose: () => void;
}) {
  const [draft, setDraft] = useState<PipelineToolPreset>(() => ({ ...preset, icon: pipelineToolIcon(preset.icon) }));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const inputNode = inputNodes.find(node => node.id === draft.inputNodeId);
  const inputFields = triggerFields(inputNode);
  const previewFields = inputFields.length > 0 ? inputFields : [{ name: "text", type: "text" as const, default: undefined, required: true }];
  const problem = pipelineToolPresetDraftProblem(draft, presets, inputNodeIds);
  function apply() {
    if (problem !== null) return;
    onApply({
      ...draft, icon: pipelineToolIcon(draft.icon),
      name: draft.name.trim(), description: draft.description.trim(),
    });
  }
  return <Modal title={isNew ? "Add tool preset" : "Edit tool preset"}
    description="Configure how Agents see this pipeline tool and where the pipeline starts."
    onClose={onClose} width="max-w-2xl"
    footer={<>
      <button type="button" className={btnSecondary} onClick={onClose}>Cancel</button>
      <button type="button" className={btnPrimary} disabled={!canWrite || problem !== null} onClick={apply}>Apply</button>
    </>}>
    <div className="space-y-4">
      <div>
        <span className={presetFieldLabelCls}>Icon</span>
        <div role="group" aria-label="Tool icon" className="mt-1.5 grid grid-cols-8 gap-1.5 sm:grid-cols-12">
          {PIPELINE_TOOL_ICON_CHOICES.map(name => {
            const Icon = iconFor(name);
            const selected = draft.icon === name;
            return <button key={name} type="button" aria-pressed={selected} aria-label={name} title={name}
              onClick={() => setDraft(current => ({ ...current, icon: name }))}
              className={`grid aspect-square cursor-pointer place-items-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 ${
                selected
                  ? "border-indigo-500 bg-indigo-600 text-white shadow-xs dark:border-indigo-400 dark:bg-indigo-500"
                  : "border-slate-200 bg-white text-slate-500 hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-600 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:border-indigo-500/60 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300"}`}>
              <Icon aria-hidden="true" className="size-4" />
            </button>;
          })}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block min-w-0">
          <span className={presetFieldLabelCls}>Tool name</span>
          <input className={`${inputCls} mt-1.5 font-mono text-xs`} value={draft.name} maxLength={64}
            disabled={!canWrite} placeholder="pipeline_review_pr" autoFocus
            onChange={e => setDraft(current => ({ ...current, name: e.target.value }))} />
          <span className={presetFieldHelpCls}>3–64 lowercase letters, digits or underscores; unique in this project.</span>
        </label>
        <div className="block min-w-0">
          <span className={presetFieldLabelCls}>Start at input node</span>
          <Select label="Start at input node" className="mt-1.5" value={draft.inputNodeId}
            disabled={!canWrite || inputNodes.length === 0} placeholder="Choose a Pipeline input node"
            onChange={id => setDraft(current => ({ ...current, inputNodeId: id }))}
            options={inputNodes.map(node => ({ value: node.id, label: inputNodeChoiceLabel(node, duplicateInputLabels) }))} />
          <span className={presetFieldHelpCls}>The tool’s inputs and start point come from this node.</span>
        </div>
      </div>
      <label className="block">
        <span className="flex items-baseline justify-between gap-2">
          <span className={presetFieldLabelCls}>Description</span>
          <span className={`text-[11px] font-normal tabular-nums ${
            draft.description.length >= PIPELINE_TOOL_DESCRIPTION_LIMIT
              ? "text-amber-600 dark:text-amber-400"
              : "text-slate-400 dark:text-neutral-500"}`}>
            {draft.description.length} / {PIPELINE_TOOL_DESCRIPTION_LIMIT} characters
          </span>
        </span>
        <textarea className={`${textareaCls} mt-1.5 min-h-20 text-xs leading-5`} rows={3}
          maxLength={PIPELINE_TOOL_DESCRIPTION_LIMIT} disabled={!canWrite}
          value={draft.description} placeholder="Describe what this tool does and when the Agent should use it."
          onChange={e => setDraft(current => ({ ...current, description: e.target.value }))} />
        <span className={presetFieldHelpCls}>Shown to the model as the tool description. Limit: {PIPELINE_TOOL_DESCRIPTION_LIMIT} characters.</span>
      </label>
      <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-3 dark:border-neutral-800 dark:bg-neutral-950/35">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">Inputs preview</p>
        {inputNode === undefined
          ? <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">Choose a Pipeline input node to preview its inputs.</p>
          : <>
              <div className="mt-2 space-y-1">
                {previewFields.map(field => <div key={field.name} className="flex flex-wrap items-center gap-1.5 text-xs">
                  <code className="font-mono font-medium text-slate-700 dark:text-neutral-200">{field.name}</code>
                  <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">{field.type}</span>
                  {field.required === true && <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30">
                    Required
                  </span>}
                  {field.default !== undefined && field.default !== "" && <span className="text-[11px] text-slate-400 dark:text-neutral-500">
                    default: <code className="font-mono">{field.default}</code></span>}
                </div>)}
              </div>
              {inputFields.length === 0 && <p className="mt-1 text-[11px] text-slate-400 dark:text-neutral-500">
                This input node has no fields, so the tool takes a single text value.
              </p>}
            </>}
      </div>
      {problem !== null && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">{problem}</p>}
      {!isNew && <div className="rounded-xl border border-red-200/80 bg-red-50/50 p-3.5 dark:border-red-500/25 dark:bg-red-500/5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-medium text-red-800 dark:text-red-300">Delete this tool preset</p>
            <p className="mt-0.5 text-xs leading-5 text-slate-600 dark:text-neutral-400">
              It will be removed from this pipeline when you save your changes.</p>
          </div>
          {confirmDelete
            ? <div className="flex items-center gap-2">
                <button type="button" className={btnSecondary} onClick={() => setConfirmDelete(false)}>Cancel</button>
                <button type="button" className={btnDanger} onClick={() => onDelete(preset.id)}>
                  <TrashIcon aria-hidden="true" className="size-4" />Remove
                </button>
              </div>
            : <button type="button" className={btnDanger} onClick={() => setConfirmDelete(true)}>
                <TrashIcon aria-hidden="true" className="size-4" />Delete
              </button>}
        </div>
      </div>}
    </div>
  </Modal>;
}

/** Default landing page for a pipeline: its run list; rows open the run page. */
function Runs({ api, client, pipeline, ctx, org, project, listPath }: {
  api: Api; client: FlowistryClient; pipeline: Pipeline; ctx: AuthContext; org: Organization; project: Project; listPath: string;
}) {
  const runs = useResource(() => api.runs(pipeline.id), [api, pipeline.id]);
  const [runOpen, setRunOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const canInspect = grants(ctx.permissions, "run:read");
  const canDispatch = grants(ctx.permissions, "task:dispatch");

  // Keep the table honest while anything is queued or in flight.
  useEffect(() => {
    if (!runs.data?.some(r => r.status === "queued" || r.status === "running")) return;
    const timer = window.setTimeout(runs.reload, 800);
    return () => window.clearTimeout(timer);
  }, [runs.data, runs.reload]);

  return <>
    <PageHeader icon={PipelineIcon}
      crumbs={[{ label: org.name, to: paths.org(org.slug) }, { label: project.productName, to: paths.product(org.slug, project.productSlug) },
    { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) },
        { label: "Pipelines", to: listPath }, { label: pipeline.name }]}
      title={pipeline.name} subtitle={`Revision ${pipeline.revision} in ${project.name}`}
      actions={<div className="flex flex-wrap gap-2">
        {canDispatch && <button className={btnPrimary} disabled={pipeline.state === "disabled"} onClick={() => setRunOpen(true)}>
          <RunIcon aria-hidden="true" className="size-4" />Run pipeline
        </button>}
      </div>} />
    <div className="space-y-4 px-4 py-6 sm:px-8">
      {notice && <p role="status" className="text-sm text-slate-600 dark:text-neutral-400">{notice}</p>}
      {!canInspect
        ? <Alert variant="info">Runs are visible with the run:read permission.</Alert>
        : <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5 dark:border-neutral-800">
            <h2 className="flex items-baseline gap-2 text-sm font-semibold">
              Runs
              {runs.data !== undefined && <span className="rounded-full bg-slate-100 px-1.5 py-px text-[10px] font-medium tabular-nums text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">
                {runs.data.length}
              </span>}
            </h2>
            <span className="text-xs text-slate-500 dark:text-neutral-400">Latest 10</span>
          </header>
          {runs.error && <div className="p-4"><Alert variant="error">{runs.error}</Alert></div>}
          {!runs.data && !runs.error && <Loading label="Loading runs…" />}
          {runs.data?.length === 0 && <div className="p-4">
            <EmptyState icon={RunIcon} title="No runs yet" description={pipeline.state === "disabled"
              ? "This pipeline is disabled. Change its state in Settings to enable runs." : "Choose Run pipeline to queue the saved graph."} />
          </div>}
          {!!runs.data?.length && <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
            {runs.data.map(run => <RunRow key={run.id} run={run} pipelineName={pipeline.name}
              to={paths.pipelineRun(org.slug, project.productSlug, project.slug, pipeline.id, run.id)} />)}
          </ul>}
        </section>}
    </div>
    {runOpen && <RunDialog api={api} client={client} org={org} project={project} pipelineId={pipeline.id} revision={pipeline.revision}
      graph={pipeline.graph}
      onClose={() => setRunOpen(false)}
      onQueued={() => { setRunOpen(false); setNotice(`Run queued for revision ${pipeline.revision}.`); runs.reload(); }} />}
  </>;
}

function RunRow({ run, pipelineName, to }: { run: PipelineRun; pipelineName: string; to: string }) {
  const status = RUN_STATUS[run.status];
  const Icon = status.icon;
  const took = runDuration(run);
  return <li>
    <Link to={to} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50 sm:px-5 dark:hover:bg-neutral-800/60">
      <Icon aria-hidden="true" className={`size-4 shrink-0 ${runStatusIconCls(status)}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{pipelineName} Run #{run.number}</span>
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 dark:text-neutral-400">
          <span>{status.label}</span>
          <span>revision {run.revision}</span>
          {took !== undefined && <span>{took}</span>}
          {run.input.trim() !== "" && <span className="truncate">{run.input}</span>}
        </span>
        {run.usage && <TokenSummary usage={run.usage} />}
      </span>
      <time dateTime={run.createdAt} className="hidden shrink-0 text-xs text-slate-500 sm:block dark:text-neutral-400">
        {new Date(run.createdAt).toLocaleString()}
      </time>
      <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-slate-400 dark:text-neutral-500" />
    </Link>
  </li>;
}

/** Second-level sidebar for one run: Overview, Flow and Log. */
function RunRail({ org, project, pipeline, runId, run, tab }: {
  org: Organization; project: Project; pipeline: Pipeline; runId: string;
  run: PipelineRunDetail | undefined; tab: RunTab;
}) {
  const runsPath = paths.pipelineRuns(org.slug, project.productSlug, project.slug, pipeline.id);
  const items: { key: RunTab; label: string; to: string; icon: typeof ActivityIcon }[] = [
    { key: "overview", label: "Overview", to: paths.pipelineRun(org.slug, project.productSlug, project.slug, pipeline.id, runId), icon: ActivityIcon },
    { key: "flow", label: "Flow", to: paths.pipelineRunFlow(org.slug, project.productSlug, project.slug, pipeline.id, runId), icon: PipelineIcon },
    { key: "log", label: "Log", to: paths.pipelineRunLog(org.slug, project.productSlug, project.slug, pipeline.id, runId), icon: BookOpenIcon },
  ];
  return <aside className="w-44 shrink-0 border-r border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
    <div className="px-4 pb-1 pt-4">
      <Link to={runsPath} className="inline-flex items-center gap-1 text-xs text-slate-400 transition-colors hover:text-indigo-600 dark:text-neutral-500 dark:hover:text-indigo-400">
        <ArrowLeftIcon className="h-3.5 w-3.5" />
        Runs
      </Link>
      <p className="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-neutral-100" title={pipeline.name}>{pipeline.name}</p>
      <p className="text-xs text-slate-500 dark:text-neutral-400">{run === undefined ? "Run" : `Run #${run.number}`}</p>
      {run !== undefined && <p className={`text-xs ${RUN_STATUS[run.status].cls}`}>{RUN_STATUS[run.status].label}</p>}
    </div>
    <nav className="mt-3 flex flex-col gap-1 px-2" aria-label="Run">
      {items.map(item => {
        const isActive = item.key === tab;
        const ItemIcon = item.icon;
        return <Link key={item.key} to={item.to} aria-current={isActive ? "page" : undefined}
          className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors ${
            isActive
              ? "bg-indigo-50 dark:bg-indigo-500/15 font-medium text-indigo-700 dark:text-indigo-300"
              : "text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 hover:text-slate-900 dark:hover:text-neutral-100"}`}>
          <ItemIcon className={`h-[18px] w-[18px] ${isActive ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400 dark:text-neutral-500"}`} />
          {item.label}
        </Link>;
      })}
    </nav>
  </aside>;
}

/** Dedicated review page for one run with its own sidebar pages: Overview, Flow and Log. */
function RunDetail({ api, client, pipeline, ctx, org, project, listPath, runId, runTab }: {
  api: Api; client: FlowistryClient; pipeline: Pipeline; ctx: AuthContext; org: Organization; project: Project; listPath: string;
  runId: string; runTab: RunTab;
}) {
  const runResource = useResource(() => api.runDetail(pipeline.id, runId), [api, pipeline.id, runId]);
  const pipelineToolsApi = useMemo(() => client.pipelineTools(org.slug, project.id), [client, org.slug, project.id]);
  const pipelineToolCatalog = useResource(() => pipelineToolsApi.list(), [pipelineToolsApi]);
  const llmProviders = useResource(() => client.getLlmProviderCatalog(), [client]);
  const runsPath = paths.pipelineRuns(org.slug, project.productSlug, project.slug, pipeline.id);
  const canDispatch = grants(ctx.permissions, "task:dispatch");
  const [runAgain, setRunAgain] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState(false);
  useEffect(() => { setInspecting(false); setSelected(null); }, [runId, runTab]);
  function inspectNode(id: string) {
    setSelected(id);
    setInspecting(true);
  }
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const run = runResource.data;
  const canCancel = grants(ctx.permissions, "run:cancel");
  async function cancelRun() {
    setCancelBusy(true); setCancelError("");
    try {
      await api.cancelRun(pipeline.id, runId);
      window.dispatchEvent(new Event("flowistry:runs-changed"));
      runResource.reload();
    } catch (err) { setCancelError(apiErrorMessage(err)); }
    finally { setCancelBusy(false); }
  }

  // Live view: keep refreshing while the worker is still reporting progress.
  useEffect(() => {
    if (run === undefined || (run.status !== "queued" && run.status !== "running")) return;
    const timer = window.setTimeout(runResource.reload, 700);
    return () => window.clearTimeout(timer);
  }, [run, runResource.reload]);

  const overlay = useMemo(() => {
    if (run === undefined) return undefined;
    const stepsByNode = new Map(run.results.map(result => [result.nodeId, result]));
    const activeEdges = new Set(run.graph.edges
      .filter(e => {
        const source = stepsByNode.get(e.from);
        const target = stepsByNode.get(e.to);
        if (source === undefined || source.skipped || target === undefined || target.skipped) return false;
        return flowEdgeActive(e, source);
      })
      .map(e => e.id));
    const stopped = run.results.find(r => r.error !== undefined);
    const live = run.status === "running" && run.currentNode !== null;
    // An interrupted run keeps `current_node`: that node is where the worker died.
    const crashed = run.status === "interrupted" && run.currentNode !== null;
    const nodeState: Map<string, "ok" | "skipped" | "failed" | "running" | "interrupted"> = new Map(run.results.map(r => [r.nodeId,
      r.error !== undefined ? "failed" as const : r.skipped ? "skipped" as const : "ok" as const]));
    if (live) nodeState.set(run.currentNode!, "running");
    else if (crashed) nodeState.set(run.currentNode!, "interrupted");
    return {
      nodeState,
      activeEdges,
      switchRoutes: new Map(run.results.filter(r => r.kind === "switch" && r.outputs.route)
        .map(r => [r.nodeId, r.outputs.route!])),
      // Connections feeding the node where the run stopped: red tells you where it died.
      failedEdges: new Set(run.graph.edges
        .filter(e => stopped !== undefined && e.to === stopped.nodeId && activeEdges.has(e.id))
        .map(e => e.id)),
      // Connections feeding the node executing right now: amber, so in-flight is obvious.
      runningEdges: new Set(run.graph.edges
        .filter(e => live && e.to === run.currentNode && activeEdges.has(e.id))
        .map(e => e.id)),
    };
  }, [run]);
  const selectedNode = run?.graph.nodes.find(node => node.id === selected);
  const selectedStep = run?.results.find(r => r.nodeId === selected);
  // Field types of the snapshot's trigger, so image values can be previewed.
  const fieldTypes = new Map(run === undefined ? []
    : triggerFields(runEntry(run.graph, run.sourceEvent, run.inputNodeId ?? null)).map(f => [f.name, f.type]));
  const status = run === undefined ? undefined : RUN_STATUS[run.status];
  const took = run === undefined ? undefined : runDuration(run);
  const subtitle = run === undefined || status === undefined
    ? undefined
    : <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
        <span>{status.label}</span>
        {took !== undefined && <span>{took}</span>}
        {run.sourceEvent && <span>{nodeCatalog[run.sourceEvent]!.label}</span>}
        <span>revision {run.revision}</span>
        <span>{new Date(run.createdAt).toLocaleString()}</span>
      </span>;
  return <>
    <div className="flex h-[calc(100dvh-3rem)] min-h-0">
      <RunRail org={org} project={project} pipeline={pipeline} runId={runId} run={run} tab={runTab} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="shrink-0">
          <PageHeader icon={PipelineIcon}
            crumbs={[{ label: org.name, to: paths.org(org.slug) }, { label: project.productName, to: paths.product(org.slug, project.productSlug) },
              { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) },
              { label: "Pipelines", to: listPath }, { label: pipeline.name, to: runsPath },
              { label: run === undefined ? "Run" : `Run #${run.number}` }]}
            title={run === undefined ? pipeline.name : `${pipeline.name} Run #${run.number}`}
            {...(subtitle !== undefined && { subtitle })}
            actions={<div className="flex flex-wrap gap-2">
              {canCancel && run !== undefined && (run.status === "queued" || run.status === "running") && <button className={btnDanger} disabled={cancelBusy} onClick={() => void cancelRun()}>
                {cancelBusy ? "Cancelling…" : "Cancel run"}
              </button>}
              {canDispatch && run !== undefined && <button className={btnPrimary} disabled={pipeline.state === "disabled"} onClick={() => setRunAgain(true)}>
                <RunIcon aria-hidden="true" className="size-4" />Run again
              </button>}
              <Link to={paths.runLogs(org.slug, project.productSlug, project.slug)} className={btnSecondary}>Run logs</Link>
              <Link to={runsPath} className={btnSecondary}>All runs</Link>
            </div>} />
        </div>
        {runResource.error && <div className="px-4 pt-4 sm:px-8"><Alert variant="error">{runResource.error}</Alert></div>}
        {cancelError !== "" && <div className="px-4 pt-4 sm:px-8"><Alert variant="error">{cancelError}</Alert></div>}
        {!run && !runResource.error && <div className="px-4 pt-4 sm:px-8"><Loading label="Loading run…" /></div>}
        {run !== undefined && runTab === "overview" && <div className="min-h-0 flex-1 overflow-y-auto">
          <RunOverview run={run} fieldTypes={fieldTypes} org={org} project={project} took={took} />
        </div>}
        {run !== undefined && runTab === "log" && <div className="min-h-0 flex-1 overflow-y-auto">
          <RunLogView run={run} />
        </div>}
        {run !== undefined && runTab === "flow" && <main className="relative flex min-h-0 flex-1 flex-col">
          <PipelineCanvas graph={run.graph} setGraph={() => {}} readOnly onNodeSelect={setSelected} onNodeInspect={inspectNode}
            pipelineTools={pipelineToolCatalog.data ?? []}
            llmProviders={llmProviders.data}
            viewKey={`${project.id}:${pipeline.id}`}
            {...(overlay !== undefined && { overlay })} />
          {/* Read-only marker with the run's failure below it, opposite the inspector. */}
          <div className="absolute left-3 top-3 z-20 flex w-[min(22rem,calc(100%-21rem))] flex-col items-start gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50/90 px-2.5 py-1 text-xs font-medium text-red-600 shadow-sm backdrop-blur dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400">
              <EyeIcon aria-hidden="true" className="size-3.5" /> View only — snapshot of the flow at run time
            </span>
            {run.error !== null && <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/95 px-3 py-2 text-xs text-red-700 shadow-sm backdrop-blur dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              <ErrorIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 break-words whitespace-pre-wrap">{run.error}</span>
            </div>}
          </div>
          {/* Inspector floats over the canvas' top-right, editor-style. */}
          <aside className="absolute right-3 top-3 z-20 max-h-[35%] w-[19rem] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur md:max-h-[calc(100%-1.5rem)] dark:border-neutral-700 dark:bg-neutral-900/95">
            {selectedNode !== undefined && <button type="button" aria-haspopup="dialog"
              onClick={() => inspectNode(selectedNode.id)}
              className="mb-3 flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/10 dark:text-indigo-300 dark:hover:bg-indigo-500/20">
              <EyeIcon className="size-4" aria-hidden="true" />View inputs and outputs
            </button>}
            {selectedNode === undefined ? <>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Flow snapshot</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">Click a node for a preview. Double-click to view inputs and outputs with Markdown.</p>
              <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-neutral-800 dark:text-neutral-400">
                <li className="flex items-center gap-2"><SuccessIcon aria-hidden="true" className="size-3.5 text-emerald-600 dark:text-emerald-400" /> Executed — green border</li>
                <li className="flex items-center gap-2"><RunningIcon aria-hidden="true" className="size-3.5 text-amber-500" /> Running — in flight now</li>
                <li className="flex items-center gap-2"><InterruptedIcon aria-hidden="true" className="size-3.5 text-orange-500" /> Interrupted — the worker died here</li>
                <li className="flex items-center gap-2"><ErrorIcon aria-hidden="true" className="size-3.5 text-red-600 dark:text-red-400" /> Failed — the run stopped here</li>
                <li className="flex items-center gap-2"><CircleMinusIcon aria-hidden="true" className="size-3.5 text-slate-400 dark:text-neutral-500" /> Skipped — inactive path</li>
                <li className="flex items-center gap-2"><span aria-hidden="true" className="h-0.5 w-4 rounded bg-slate-400 dark:bg-neutral-500" /> Not reached</li>
                <li className="flex items-center gap-2"><span aria-hidden="true" className="h-0.5 w-4 rounded bg-emerald-500" /> Carried a value</li>
                <li className="flex items-center gap-2"><span aria-hidden="true" className="h-0.5 w-4 rounded bg-red-500" /> Flow into the failure</li>
                <li className="flex items-center gap-2"><span aria-hidden="true" className="h-0.5 w-4 rounded bg-slate-300 dark:bg-neutral-600" /> Unused flow</li>
              </ul>
            </> : selectedStep === undefined ? <>
              <h2 className="break-words text-sm font-semibold">{selectedNode.label}</h2>
              <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">No values recorded yet.</p>
            </> : <>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-neutral-100">
                {selectedStep.error !== undefined
                  ? <ErrorIcon aria-hidden="true" className="size-4 text-red-500" />
                  : selectedStep.skipped
                    ? <CircleMinusIcon aria-hidden="true" className="size-4 text-slate-400 dark:text-neutral-500" />
                    : <SuccessIcon aria-hidden="true" className="size-4 text-emerald-600 dark:text-emerald-400" />}
                {selectedStep.label}
                {(selectedStep.ms !== undefined || selectedStep.iterations !== undefined) && <span className="ml-auto flex items-center gap-2 font-mono text-xs font-normal text-slate-400 dark:text-neutral-500">
                  {selectedStep.iterations !== undefined && <span>{selectedStep.iterations} {selectedStep.iterations === 1 ? "iteration" : "iterations"}</span>}
                  {selectedStep.ms !== undefined && <span>{formatDuration(selectedStep.ms)}</span>}</span>}
              </h2>
              {selectedStep.error !== undefined && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{selectedStep.error}</p>}
              {selectedStep.skipped && <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">No flow path reached this node, so it did not run.</p>}
              <PortValues step={selectedStep} />
            </>}
          </aside>
          {inspecting && selectedNode !== undefined && <RunNodeInspector node={selectedNode} step={selectedStep} run={run}
            api={api} pipelineId={pipeline.id}
            onClose={() => setInspecting(false)} />}
        </main>}
      </div>
    </div>
    {runAgain && run !== undefined && <RunDialog api={api} client={client} org={org} project={project} pipelineId={pipeline.id} revision={pipeline.revision}
      graph={pipeline.graph} initialInputNodeId={run.inputNodeId ?? undefined} initialValues={runValues(run)}
      onClose={() => setRunAgain(false)} onQueued={id => navigate(paths.pipelineRun(org.slug, project.productSlug, project.slug, pipeline.id, id))} />}
  </>;
}

const runCard = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900";

/** Run overview page: inputs, timings, resource graphs, workspace and artifacts. */
function RunOverview({ run, fieldTypes, org, project, took }: {
  run: PipelineRunDetail; fieldTypes: Map<string, "text" | "markdown" | "number" | "boolean" | "image" | "date">;
  org: Organization; project: Project; took: string | undefined;
}) {
  const entries = Object.entries(runValues(run));
  const values = run.values ?? {};
  const ticketNumber = values.ticketNumber;
  const ticketTitle = values.title;
  const matchedTriggers = run.sourceEvent === null ? [] : run.graph.nodes.filter(node => isTicketSource(node.kind)
    && ticketSourceMatches(node, run.sourceEvent!, {
      ...(values.approvalKey !== undefined ? { approvalKey: values.approvalKey } : {}),
      ...(values.changedKeys !== undefined ? { changedKeys: values.changedKeys } : {}),
      ...(values.boardId !== undefined ? { boardId: values.boardId } : {}),
      ...(values.typeId !== undefined ? { typeId: values.typeId } : {}),
      ...(values.statusId !== undefined ? { statusId: values.statusId } : {}),
    })).map(node => node.label);
  const starter = run.startedBy == null
    ? undefined
    : run.startedBy.name !== "" && run.startedBy.name !== run.startedBy.email
      ? `${run.startedBy.name} (${run.startedBy.email})`
      : run.startedBy.name || run.startedBy.email;
  const inputNodeName = run.inputNodeId === null || run.inputNodeId === undefined
    ? undefined : manualInputNodes(run.graph).find(node => node.id === run.inputNodeId)?.label;
  return <div className="space-y-5 px-4 py-6 sm:px-8">
    {run.error !== null && run.error !== "" && <Alert variant="error" title="Run failed">{run.error}</Alert>}
    <section className={runCard}>
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/30">
          <RunIcon aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">Why it started</h2>
          {run.parentRun ? <p className="mt-1 text-sm">Called by <Link className="text-indigo-600 hover:underline dark:text-indigo-400"
            to={paths.pipelineRun(org.slug, project.productSlug, project.slug, run.parentRun.pipelineId, run.parentRun.id)}>
            {run.parentRun.name} Run #{run.parentRun.number}</Link>{inputNodeName !== undefined && <> from input node{" "}
            <strong className="font-semibold text-slate-900 dark:text-neutral-100">{inputNodeName}</strong></>}</p> : run.sourceEvent !== null ? <>
            <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-neutral-300">
              {ticketNumber !== undefined ? `Ticket #${ticketNumber}` : "A ticket"}
              {ticketTitle !== undefined && ticketTitle !== "" && ` “${ticketTitle}”`} fired the{" "}
              <strong className="font-semibold text-slate-900 dark:text-neutral-100">{TICKET_EVENT_LABELS[run.sourceEvent]}</strong> ticket event
              {matchedTriggers.length > 0 && <> and matched {matchedTriggers.map(label => `“${label}”`).join(", ")}</>}.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/25">
                Ticket {TICKET_EVENT_LABELS[run.sourceEvent]}
              </span>
              {matchedTriggers.map(label => <span key={label}
                className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">{label}</span>)}
              {ticketNumber !== undefined && Number.isFinite(Number(ticketNumber)) && <Link
                to={paths.ticket(org.slug, project.productSlug, project.slug, Number(ticketNumber))}
                className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">Open ticket #{ticketNumber}</Link>}
            </div>
          </> : <>
            <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-neutral-300">
              Started manually{starter !== undefined && <> by <strong className="font-semibold text-slate-900 dark:text-neutral-100">{starter}</strong></>}
              {inputNodeName !== undefined && <> using input node <strong className="font-semibold text-slate-900 dark:text-neutral-100">{inputNodeName}</strong></>}
              {run.actionLabel ? <> via ticket action <strong>{run.actionLabel}</strong>.</> : " from the pipeline run dialog."}
            </p>
            {!run.actionLabel && <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
              No ticket event triggered this run.</p>}
          </>}
          {!!run.children?.length && <div className="mt-3 space-y-1 text-sm">
            <h3 className="font-medium">Child runs</h3>
            {run.children.map(child => <Link key={child.id} className="block text-indigo-600 hover:underline dark:text-indigo-400"
              to={paths.pipelineRun(org.slug, project.productSlug, project.slug, child.pipelineId, child.id)}>
              {child.name} Run #{child.number} ({RUN_STATUS[child.status].label})</Link>)}
          </div>}
        </div>
      </div>
    </section>
    {run.usage && <section className={runCard}>
      <RunTokenUsage usage={run.usage} results={run.results} />
    </section>}
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <section className={runCard}>
        <h2 className="text-base font-semibold">Inputs</h2>
        {entries.length === 0
          ? <p className="mt-2 text-sm text-slate-500 dark:text-neutral-400">This run had no trigger input values.</p>
          : <dl className="mt-3 space-y-2">
            {entries.map(([port, value]) => <div key={port} className="flex items-start gap-2.5">
              <ValueChip port={port} kind="run" />
              {fieldTypes.get(port) === "image" && value !== ""
                ? <span className="flex min-w-0 flex-col items-start gap-1">
                  <ZoomableImage src={value} alt={port} imgClassName="size-20 object-cover" />
                  <a href={value} target="_blank" rel="noreferrer"
                    className="break-all text-[11px] text-indigo-600 hover:underline dark:text-indigo-400">Open image</a>
                </span>
                : <code className="min-w-0 break-words whitespace-pre-wrap text-sm text-slate-700 dark:text-neutral-200">{value || "—"}</code>}
            </div>)}
          </dl>}
      </section>
      <section className={runCard}>
        <h2 className="text-base font-semibold">Timing</h2>
        <ul className="mt-3 space-y-1.5 text-sm">
          {run.results.map(step => <li key={step.nodeId} className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate">{step.label}</span>
            {step.tools !== undefined && step.tools.length > 0 && <span title={`${step.tools.length} tool calls`}
              className="shrink-0 rounded bg-amber-50 px-1 py-px text-[10px] font-medium text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
              {step.tools.length} {step.tools.length === 1 ? "tool" : "tools"}</span>}
            <span className="shrink-0 font-mono text-xs text-slate-500 dark:text-neutral-400">{step.skipped ? "—" : formatDuration(step.ms ?? 0)}</span>
          </li>)}
          {run.status === "running" && <li className="flex items-baseline gap-2 text-amber-600 dark:text-amber-400">
            <span className="min-w-0 flex-1 truncate">
              {run.graph.nodes.find(n => n.id === run.currentNode)?.label ?? run.currentNode ?? "…"}</span>
            <span className="shrink-0 font-mono text-xs">running…</span>
          </li>}
          {run.status === "interrupted" && run.currentNode !== null && <li className="flex items-baseline gap-2 text-orange-600 dark:text-orange-400">
            <span className="min-w-0 flex-1 truncate">
              {run.graph.nodes.find(n => n.id === run.currentNode)?.label ?? run.currentNode}</span>
            <span className="shrink-0 font-mono text-xs">interrupted</span>
          </li>}
          {run.status === "queued" && <li className="text-sm text-slate-400 dark:text-neutral-500">Waiting for an available runner…</li>}
          {took !== undefined && <li className="flex items-baseline gap-2 border-t border-slate-100 pt-1.5 font-medium dark:border-neutral-800">
            <span className="min-w-0 flex-1 truncate">Total</span>
            <span className="shrink-0 font-mono text-xs">{took}</span>
          </li>}
        </ul>
      </section>
    </div>
    <section className={runCard}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-base font-semibold">Resources</h2>
        <span className="text-xs text-slate-500 dark:text-neutral-400">
          {run.metrics === undefined || run.metrics.length === 0 ? "No samples" : "Memory, workspace and disk over time"}</span>
      </div>
      {(run.metrics?.length ?? 0) > 0
        ? <div className="mt-3"><RunResourceCharts metrics={run.metrics ?? []} startedAt={run.startedAt} finishedAt={run.finishedAt} /></div>
        : <p className="mt-2 text-sm text-slate-500 dark:text-neutral-400">No resource samples were captured for this run.</p>}
    </section>
    {(run.workspace != null || (run.artifacts?.length ?? 0) > 0) && <div className="grid items-start gap-5 lg:grid-cols-2">
      {run.workspace != null && <section className={runCard}>
        <h2 className="text-base font-semibold">Workspace</h2>
        <dl className="mt-3 space-y-1.5 text-xs">
          {Object.entries(run.workspace).filter(([, value]) => value !== null && value !== undefined && value !== "")
            .map(([key, value]) => <div key={key} className="flex gap-2">
              <dt className="w-28 shrink-0 text-slate-400 dark:text-neutral-500">{key}</dt>
              <dd className="min-w-0 break-words font-mono text-slate-600 dark:text-neutral-300">
                {Array.isArray(value) ? value.join(", ") : typeof value === "object" ? JSON.stringify(value) : String(value)}</dd>
            </div>)}
        </dl>
      </section>}
      {(run.artifacts?.length ?? 0) > 0 && <section className={runCard}>
        <h2 className="text-base font-semibold">Artifacts</h2>
        <ul className="mt-3 space-y-1.5 text-xs">
          {(run.artifacts ?? []).map(artifact => <li key={artifact.id} className="flex items-baseline gap-2">
            <a href={`/api/orgs/${encodeURIComponent(org.slug)}/projects/${encodeURIComponent(project.id)}/artifacts/${artifact.id}`}
              target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-indigo-600 hover:underline dark:text-indigo-400">
              {artifact.name}</a>
            <span className="shrink-0 font-mono text-[10px] text-slate-400 dark:text-neutral-500">{artifact.kind}, {artifact.size} B</span>
          </li>)}
        </ul>
      </section>}
    </div>}
  </div>;
}

/** Run log page: overall terminal-like log plus the concrete inputs/outputs of every node. */
function RunLogView({ run }: { run: PipelineRunDetail }) {
  const [copied, setCopied] = useState(false);
  const resultsByNode = new Map(run.results.map(result => [result.nodeId, result]));
  const nodeEntries = run.graph.nodes.map(node => ({ node, step: resultsByNode.get(node.id) }));
  const logSize = new TextEncoder().encode(run.log ?? "").byteLength;
  async function copyLog() {
    if ((run.log ?? "") === "") return;
    try {
      await navigator.clipboard.writeText(run.log ?? "");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard may be unavailable */ }
  }
  return <div className="space-y-5 px-4 py-6 sm:px-8">
    {run.error !== null && run.error !== "" && <Alert variant="error" title="Run failed">{run.error}</Alert>}
    <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-slate-100 shadow-sm">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Terminal log</h2>
          <p className="text-[11px] text-slate-400">Runner output, command streams and Log node messages for this run</p>
        </div>
        <span className="font-mono text-[10px] text-slate-500">{logSize.toLocaleString()} B</span>
        <button type="button" disabled={(run.log ?? "") === ""} onClick={() => void copyLog()}
          className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 disabled:cursor-default disabled:opacity-40">
          <CopyIcon aria-hidden="true" className="size-3.5" />{copied ? "Copied" : "Copy"}
        </button>
      </div>
      {(run.log ?? "") !== ""
        ? <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-5 text-slate-100">{run.log}</pre>
        : <p className="px-4 py-8 text-center text-sm text-slate-400">
          No log output for this run yet. Run command output and Log nodes appear here.
        </p>}
    </section>
    <section>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Node output</h2>
          <p className="text-xs text-slate-500 dark:text-neutral-400">The concrete inputs and outputs of every node in this pipeline run</p>
        </div>
        <span className="text-xs tabular-nums text-slate-400 dark:text-neutral-500">{nodeEntries.length} nodes</span>
      </div>
      <div className="space-y-3">
        {nodeEntries.map(({ node, step }) => {
          const running = run.status === "running" && run.currentNode === node.id;
          const interrupted = run.status === "interrupted" && run.currentNode === node.id;
          const failed = step?.error !== undefined;
          const skipped = step?.skipped === true;
          return <article key={node.id} className={`rounded-xl border bg-white shadow-sm dark:bg-neutral-900 ${
            failed ? "border-red-300 dark:border-red-500/40"
              : skipped ? "border-slate-200 opacity-75 dark:border-neutral-800"
                : "border-slate-200 dark:border-neutral-800"}`}>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5 dark:border-neutral-800">
              {failed ? <ErrorIcon aria-hidden="true" className="size-4 shrink-0 text-red-500" />
                : running ? <RunningIcon aria-hidden="true" className="size-4 shrink-0 animate-spin text-amber-500" />
                  : interrupted ? <InterruptedIcon aria-hidden="true" className="size-4 shrink-0 text-orange-500" />
                    : skipped ? <CircleMinusIcon aria-hidden="true" className="size-4 shrink-0 text-slate-400 dark:text-neutral-500" />
                      : step !== undefined ? <SuccessIcon aria-hidden="true" className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        : <span className="size-4 shrink-0 rounded-full border border-slate-300 dark:border-neutral-600" />}
              <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 dark:text-neutral-100">{node.label}</h3>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">
                {nodeCatalog[node.kind]?.label ?? node.kind}</span>
              {step?.iterations !== undefined && <span className="font-mono text-[11px] text-slate-400 dark:text-neutral-500">
                {step.iterations} {step.iterations === 1 ? "iteration" : "iterations"}</span>}
              {step?.ms !== undefined && <span className="font-mono text-[11px] text-slate-400 dark:text-neutral-500">{formatDuration(step.ms)}</span>}
            </div>
            <div className="px-4 pb-4">
              {failed && <p className="mt-3 rounded-md bg-red-50 px-2.5 py-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300">{step!.error}</p>}
              {step === undefined
                ? <p className="mt-3 text-xs text-slate-500 dark:text-neutral-400">
                  {running ? "Running now…" : interrupted ? "Run was interrupted before this node finished." : "Not reached in this run."}</p>
                : skipped
                  ? <p className="mt-3 text-xs text-slate-500 dark:text-neutral-400">Skipped — no active flow path reached this node.</p>
                  : <PortValues step={step} />}
            </div>
          </article>;
        })}
      </div>
    </section>
  </div>;
}

function PortValues({ step }: { step: NodeResult }) {
  return <div className="mt-4 space-y-4">
    {step.usage && <NodeTokenUsage usage={step.usage} />}
    <PortSection title="Inputs" kind="in" entries={Object.entries(step.inputs)} empty="No inputs — this node starts the flow." />
    <PortSection title="Outputs" kind="out" entries={Object.entries(step.outputs)} empty={step.skipped ? "Nothing flowed through this path." : "No outputs."} />
    {step.tools !== undefined && step.tools.length > 0 && <ToolCalls step={step} />}
    {step.context !== undefined && step.context.length > 0 && <MemoryContext step={step} />}
  </div>;
}

/** What a Project memory node resolved: the entries it used and when each was last verified. */
function MemoryContext({ step }: { step: NodeResult }) {
  return <section>
    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">Memory context</h3>
    <ul className="mt-2 space-y-1">
      {(step.context ?? []).map(entry => <li key={entry.key}
        className="flex items-baseline gap-2 rounded-md border border-slate-200 px-2 py-1.5 text-xs dark:border-neutral-700">
        <BookOpenIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400 dark:text-neutral-500" />
        <code className="min-w-0 flex-1 truncate font-mono text-slate-700 dark:text-neutral-200">{entry.key}</code>
        <span className="shrink-0 text-[10px] text-slate-400 dark:text-neutral-500">
          verified {new Date(entry.verifiedAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</span>
      </li>)}
    </ul>
  </section>;
}

/** Pretty-prints a JSON payload for the trace; anything unparsable is shown as it arrived. */
function prettyJson(text: string): string {
  try {
    const parsed: unknown = JSON.parse(text);
    const pretty = JSON.stringify(parsed, null, 2);
    return pretty.length > 4000 ? `${pretty.slice(0, 4000)}…` : pretty;
  } catch { return text; }
}

/** What an Agent did: each tool call the model asked for, what it sent and what came back. */
function ToolCalls({ step }: { step: NodeResult }) {
  const calls = step.tools ?? [];
  return <section>
    <h3 className="flex items-baseline gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
      Tool calls
      <span className="rounded-full bg-amber-50 px-1.5 py-px text-[10px] tabular-nums text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
        {calls.length}</span>
      {step.turns !== undefined && <span className="font-normal normal-case tracking-normal text-slate-400 dark:text-neutral-500">
        {step.turns} {step.turns === 1 ? "turn" : "turns"}</span>}
    </h3>
    <ol className="mt-2 space-y-2">
      {calls.map((call, index) => <li key={`${call.name}-${index}`}
        className="overflow-hidden rounded-lg border border-slate-200 dark:border-neutral-700">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-2.5 py-1.5 dark:border-neutral-800 dark:bg-neutral-800/40">
          {call.pipeline !== undefined
            ? <PipelineIcon aria-hidden="true" className="size-3.5 shrink-0 text-violet-500 dark:text-violet-300" />
            : <WrenchIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400 dark:text-neutral-500" />}
          <code className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-slate-700 dark:text-neutral-200">{call.name}</code>
          {call.pipeline !== undefined && <span className="shrink-0 rounded bg-violet-50 px-1.5 py-0.5 text-[10px] font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">
            pipeline
          </span>}
          <span className="flex shrink-0 items-center gap-2 font-mono text-[10px] text-slate-400 dark:text-neutral-500">
            <span>turn {call.turn}</span><span>{formatDuration(call.ms)}</span></span>
        </div>
        {call.pipeline !== undefined && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-slate-100 px-2.5 py-1.5 text-[11px] text-slate-500 dark:border-neutral-800 dark:text-neutral-400">
          <span className="font-medium text-slate-700 dark:text-neutral-200">{call.pipeline.pipelineName}</span>
          {call.pipeline.runNumber !== null && <span>Run #{call.pipeline.runNumber}</span>}
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">
            {call.pipeline.mode === "queue" ? "queue and continue" : "wait for completion"}
          </span>
        </div>}
        <div className="space-y-1.5 px-2.5 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-neutral-500">Arguments</p>
          <pre className="max-h-40 overflow-auto rounded bg-slate-50 p-1.5 font-mono text-[11px] leading-4 text-slate-700 dark:bg-neutral-950/50 dark:text-neutral-300">{prettyJson(call.arguments)}</pre>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-neutral-500">Result</p>
          <pre className="max-h-52 overflow-auto rounded bg-slate-50 p-1.5 font-mono text-[11px] leading-4 text-slate-700 dark:bg-neutral-950/50 dark:text-neutral-300">{prettyJson(call.result)}</pre>
        </div>
      </li>)}
    </ol>
  </section>;
}

function PortSection({ title, kind, entries, empty }: {
  title: string; kind: "in" | "out"; entries: [string, string][]; empty: string;
}) {
  return <section>
    <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">{title}</h3>
    {entries.length === 0
      ? <p className="mt-1.5 text-xs text-slate-400 dark:text-neutral-500">{empty}</p>
      : <dl className="mt-2 space-y-2">
        {entries.map(([port, v]) => <div key={port} className={port === "json" ? "flex flex-col items-start gap-1 text-xs" : "flex items-start gap-2.5"}>
          <ValueChip port={port} kind={kind} />
          {port === "json" ? <dd className="w-full"><PackedJson text={v} /></dd>
            : <dd className="min-w-0 break-words whitespace-pre-wrap text-xs text-slate-700 dark:text-neutral-200"><code>{v === "" ? "“” empty" : v}</code></dd>}
        </div>)}
      </dl>}
  </section>;
}

/** Port label pill: run input, node input, or node output. */
function ValueChip({ port, kind }: { port: string; kind: "run" | "in" | "out" }) {
  const cls = kind === "out"
    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
    : kind === "in"
      ? "bg-slate-100 text-slate-600 dark:bg-neutral-800 dark:text-neutral-300"
      : "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300";
  return <dt className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide ${cls}`}>{port}</dt>;
}

function inputNodeChoiceLabel(node: GraphNode, duplicateLabels: ReadonlySet<string>): string {
  return `${node.label}${duplicateLabels.has(node.label) ? ` (${node.id})` : ""}`;
}

/** Queues one run of the saved graph; shared by the runs page, run page, and editor. */
function RunDialog({ api, client, org, project, pipelineId, revision, graph, initialInputNodeId, initialValues, onClose, onQueued }: {
  api: Api; client: FlowistryClient; org: Organization; project: Project; pipelineId: string; revision: number;
  graph: Graph; initialInputNodeId?: string | undefined; initialValues?: Record<string, string>;
  onClose: () => void; onQueued: (runId: string) => void;
}) {
  const inputNodes = useMemo(() => manualInputNodes(graph), [graph]);
  const duplicateInputLabels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of inputNodes) counts.set(node.label, (counts.get(node.label) ?? 0) + 1);
    return new Set([...counts].filter(([, count]) => count > 1).map(([label]) => label));
  }, [inputNodes]);
  // Pipelines with no Pipeline input node can still be started by hand from a ticket trigger.
  const ticketSourceNode = useMemo(() =>
    inputNodes.length === 0 ? graph.nodes.find(node => isTicketSource(node.kind) && !isApprovalTrigger(node.kind)) : undefined,
    [graph, inputNodes.length]);
  const ticketMode = ticketSourceNode !== undefined && (ticketSourceNode.fields?.length ?? 0) === 0;
  const [inputNodeId, setInputNodeId] = useState<string>(() =>
    initialInputNodeId !== undefined && inputNodes.some(node => node.id === initialInputNodeId)
      ? initialInputNodeId
      : inputNodes[0]?.id ?? "");
  const selectedInputNode = inputNodes.find(node => node.id === inputNodeId) ?? inputNodes[0];
  const entryNode = selectedInputNode ?? ticketSourceNode;
  const fields = triggerFields(entryNode);
  const [values, setValues] = useState<Record<string, string>>(() => seedRunValues(fields, initialValues));
  const [selectedTicketId, setSelectedTicketId] = useState(() => initialValues?.ticketId ?? "");
  const [fileNames, setFileNames] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const filesApi = useMemo(() => client.files(org.slug, project.id), [client, org.slug, project.id]);
  const uploadedIds = useRef<string[]>([]);
  function discardUploads() {
    const ids = uploadedIds.current;
    uploadedIds.current = [];
    for (const id of ids) void filesApi.remove(id).catch(() => undefined);
  }
  useEffect(() => () => {
    const ids = uploadedIds.current;
    uploadedIds.current = [];
    for (const id of ids) void filesApi.remove(id).catch(() => undefined);
  }, [filesApi]);
  const ticketChoices = useResource(async () => {
    if (!ticketMode) return [];
    const boards = await client.boards(org.slug, project.id).list();
    const groups = await Promise.all(boards.map(async board => {
      const rows = await client.tickets(org.slug, project.id).list(board.id);
      return rows.map(ticket => ({ ...ticket, boardName: board.name }));
    }));
    return groups.flat().sort((a, b) => a.number - b.number);
  }, [client, org.slug, project.id, ticketMode]);
  const ticketChoicesLoading = ticketMode && ticketChoices.data === undefined && ticketChoices.error === null;
  const selectedTicket = (ticketChoices.data ?? []).find(ticket => ticket.id === selectedTicketId);
  const multipleTicketBoards = new Set((ticketChoices.data ?? []).map(ticket => ticket.boardName)).size > 1;

  function change(name: string, value: string) {
    setValues(v => ({ ...v, [name]: value }));
    setRequestId(crypto.randomUUID());
  }
  function changeInputNode(id: string) {
    const nextNode = inputNodes.find(node => node.id === id);
    setInputNodeId(id);
    setValues(seedRunValues(triggerFields(nextNode)));
    setFileNames({});
    discardUploads();
    setError("");
    setRequestId(crypto.randomUUID());
  }
  function chooseTicket(id: string) {
    setSelectedTicketId(id);
    const ticket = (ticketChoices.data ?? []).find(row => row.id === id);
    if (ticket !== undefined) {
      setValues({
        title: ticket.title,
        ticketId: ticket.id,
        ticketNumber: String(ticket.number),
        statusId: ticket.statusId,
        typeId: ticket.typeId,
        boardId: ticket.boardId,
      });
    }
    setError("");
    setRequestId(crypto.randomUUID());
  }
  async function pickImage(field: TriggerField, file: File | undefined) {
    if (file === undefined) return;
    setUploading(field.name); setError("");
    try {
      const uploaded = await uploadProjectImage(filesApi, file);
      uploadedIds.current.push(uploaded.id);
      change(field.name, uploaded.url);
      setFileNames(names => ({ ...names, [field.name]: uploaded.name }));
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setUploading(""); }
  }
  function closeDialog() {
    if (busy) return;
    discardUploads();
    onClose();
  }
  const fieldsIssue = fieldsProblem(fields, values);
  async function submit() {
    if (fieldsIssue !== undefined) return;
    setBusy(true); setError("");
    try {
      const inputNodePatch = selectedInputNode === undefined ? {} : { inputNodeId: selectedInputNode.id };
      const created = fields.length > 0
        ? await api.run(pipelineId, { requestId, revision, values, ...inputNodePatch })
        : await api.run(pipelineId, { requestId, revision, input: values.text ?? "", ...inputNodePatch });
      discardUploads();
      window.dispatchEvent(new Event("flowistry:runs-changed"));
      onQueued(created.id);
    } catch (err) { setError(apiErrorMessage(err)); setBusy(false); }
  }
  const chosenInput = selectedInputNode === undefined ? undefined : inputNodeChoiceLabel(selectedInputNode, duplicateInputLabels);
  if (approvalOnly(graph)) return <Modal title="Waiting for a review decision" onClose={onClose}
    footer={<button className={btnSecondary} onClick={onClose}>Close</button>}>
    <p className="text-sm">This pipeline starts automatically from a matching ticket approval decision while enabled.</p>
  </Modal>;
  return <Modal title="Run pipeline" width="max-w-2xl" onClose={closeDialog}
    description={ticketMode
      ? `Run the saved graph at revision ${revision} for the selected ticket. Its title, number, column, type and board seed the ticket trigger.`
      : fields.length > 0
        ? `${inputNodes.length > 1 && chosenInput !== undefined ? `Start input “${chosenInput}”. ` : ""}Run the saved graph at revision ${revision} with values for its pipeline input fields.`
        : `Run the saved graph at revision ${revision}. This pipeline has no inputs to fill.`}
    footer={<button className={btnPrimary} disabled={busy || uploading !== "" || fieldsIssue !== undefined || (ticketMode && selectedTicketId === "")}
      onClick={() => void submit()}>{busy ? "Queuing…" : "Queue run"}</button>}>
    <div className="space-y-3">
      {inputNodes.length > 1 && <label className="block text-sm">Input node
        <span className="mt-0.5 block text-xs text-slate-500 dark:text-neutral-400">
          Choose which Pipeline input node starts this run and supplies the fields below.
        </span>
        <Select className="mt-1" label="Input node" disabled={busy} value={selectedInputNode?.id ?? ""}
          onChange={changeInputNode} options={inputNodes.map(node => ({
            value: node.id, label: inputNodeChoiceLabel(node, duplicateInputLabels),
          }))} />
      </label>}
      {ticketMode
        ? <div className="space-y-2">
          <label className="block text-sm">Ticket
            <span className="mt-0.5 block text-xs text-slate-500 dark:text-neutral-400">
              Choose the ticket to pass into “{ticketSourceNode.label}”. The manual run is linked to the ticket’s Runs list.
            </span>
            <Select label="Ticket" className="mt-1" disabled={busy || ticketChoicesLoading}
              value={selectedTicketId} onChange={chooseTicket} placeholder="Saved ticket (no longer in this project)"
              options={[
                { value: "", label: ticketChoicesLoading ? "Loading tickets…" : "Choose a ticket…" },
                ...(ticketChoices.data ?? []).map(ticket => ({
                  value: ticket.id, label: `#${ticket.number}`,
                  caption: multipleTicketBoards ? `${ticket.boardName}: ${ticket.title}` : ticket.title,
                })),
              ]} />
          </label>
          {ticketChoices.error && <Alert variant="error">{ticketChoices.error}</Alert>}
          {ticketChoices.data?.length === 0 && <p className="text-xs text-slate-500 dark:text-neutral-400">
            No tickets exist in this project yet. Create a ticket on a board first.
          </p>}
          {selectedTicket !== undefined && <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 dark:border-neutral-700 dark:bg-neutral-900/60">
            <p className="text-sm font-medium text-slate-900 dark:text-neutral-100">#{selectedTicket.number}: {selectedTicket.title}</p>
            {selectedTicket.description.trim() !== "" && <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-slate-500 dark:text-neutral-400">
              {selectedTicket.description}
            </p>}
          </div>}
        </div>
        : fields.length === 0
          ? <p className="text-sm text-slate-500 dark:text-neutral-400">
            This pipeline has no inputs to fill. The run starts immediately.
          </p>
          : fields.map(field => <FieldInput key={field.id} field={field} value={values[field.name] ?? ""}
              fileName={fileNames[field.name]} uploading={uploading === field.name} disabled={busy}
              onChange={v => change(field.name, v)} onPick={file => void pickImage(field, file)} />)}
      {fieldsIssue !== undefined && <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">{fieldsIssue}</p>}
      {error !== "" && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}

const HISTORY_LIMIT = 100;
const MOVE_COALESCE_MS = 800;

interface GraphHistoryState {
  graph: Graph;
  past: Graph[];
  future: Graph[];
  /** A node drag emits a move per pointer event; remember the last one so it undoes in one step. */
  lastMove: { nodeId: string; at: number } | null;
}

type GraphHistoryAction =
  | { type: "set"; update: SetStateAction<Graph>; at: number }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset"; graph: Graph };

const seedGraphHistory = (graph: Graph): GraphHistoryState => ({ graph, past: [], future: [], lastMove: null });

/** Returns the dragged node id when the only change is that node's x/y position. */
function movedNodeId(before: Graph, after: Graph): string | null {
  if (before.version !== after.version) return null;
  if (before.nodes.length !== after.nodes.length) return null;
  if (JSON.stringify(before.edges) !== JSON.stringify(after.edges)) return null;
  let moved: string | null = null;
  for (let index = 0; index < before.nodes.length; index += 1) {
    const a = before.nodes[index]!;
    const b = after.nodes[index]!;
    if (a.id !== b.id) return null;
    if (a === b) continue;
    if (a.x !== b.x || a.y !== b.y) {
      if (moved !== null) return null;
      moved = a.id;
    }
    if (JSON.stringify({ ...a, x: 0, y: 0 }) !== JSON.stringify({ ...b, x: 0, y: 0 })) return null;
  }
  return moved;
}

function graphHistoryReducer(state: GraphHistoryState, action: GraphHistoryAction): GraphHistoryState {
  switch (action.type) {
    case "set": {
      const next = typeof action.update === "function" ? action.update(state.graph) : action.update;
      if (next === state.graph) return state;
      const moved = movedNodeId(state.graph, next);
      if (moved !== null && state.lastMove?.nodeId === moved && action.at - state.lastMove.at <= MOVE_COALESCE_MS) {
        return { ...state, graph: next, lastMove: { nodeId: moved, at: action.at } };
      }
      return {
        graph: next,
        past: [...state.past, state.graph].slice(-HISTORY_LIMIT),
        future: [],
        lastMove: moved === null ? null : { nodeId: moved, at: action.at },
      };
    }
    case "undo": {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1]!;
      return {
        graph: previous,
        past: state.past.slice(0, -1),
        future: [state.graph, ...state.future].slice(0, HISTORY_LIMIT),
        lastMove: null,
      };
    }
    case "redo": {
      if (state.future.length === 0) return state;
      const next = state.future[0]!;
      return {
        graph: next,
        past: [...state.past, state.graph].slice(-HISTORY_LIMIT),
        future: state.future.slice(1),
        lastMove: null,
      };
    }
    case "reset":
      return seedGraphHistory(action.graph);
  }
}

function Editor({ api, client, initial, ctx, org, project, onSaved }: {
  api: Api; client: FlowistryClient; initial: Pipeline; ctx: AuthContext; org: Organization; project: Project;
  onSaved?: (pipeline: Pipeline) => void;
}) {
  const runsPath = paths.pipelineRuns(org.slug, project.productSlug, project.slug, initial.id);
  const [saved, setSaved] = useState(initial);
  const filesApi = useMemo(() => client.files(org.slug, project.id), [client, org.slug, project.id]);
  const images = useDescriptionImages(filesApi, org, project);
  const [name, setName] = useState(initial.name);
  const [renameStart, setRenameStart] = useState<string | null>(null);
  const [graphState, dispatchGraph] = useReducer(graphHistoryReducer, initial.graph, seedGraphHistory);
  const graph = graphState.graph;
  const setGraph = useCallback<Dispatch<SetStateAction<Graph>>>(update => {
    dispatchGraph({ type: "set", update, at: Date.now() });
  }, []);
  const undo = useCallback(() => dispatchGraph({ type: "undo" }), []);
  const redo = useCallback(() => dispatchGraph({ type: "redo" }), []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [runOpen, setRunOpen] = useState(false);
  const [editingNode, setEditingNode] = useState<GraphNode | null>(null);
  const [editingNodeTool, setEditingNodeTool] = useState<string | null>(null);
  const [confirmSave, setConfirmSave] = useState(false);
  const llmProviders = useResource(() => client.getLlmProviderCatalog(), [client]);
  const boardApi = useMemo(() => client.tickets(org.slug, project.id), [client, org.slug, project.slug]);
  const boardsApi = useMemo(() => client.boards(org.slug, project.id), [client, org.slug, project.slug]);
  const boards = useResource(() => boardsApi.list(), [boardsApi]);
  const boardList = useMemo(() => boards.data ?? [], [boards.data]);
  const templateApi = useMemo(() => client.templates(org.slug, project.id), [client, org.slug, project.slug]);
  const pipelineToolsApi = useMemo(() => client.pipelineTools(org.slug, project.id), [client, org.slug, project.id]);
  const availablePipelineTools = useResource(() => pipelineToolsApi.list(), [pipelineToolsApi]);
  const pipelineToolCatalog = useMemo(() => availablePipelineTools.data ?? [], [availablePipelineTools.data]);
  const canWrite = grants(ctx.permissions, "project:write");
  const canInspect = grants(ctx.permissions, "run:read");
  // The node popup is the only reader of the library and of past traces, so neither is fetched
  // for a plain look at the canvas.
  const opened = editingNode !== null;
  const library = useResource(async () => (opened ? templateApi.list() : []), [templateApi, opened]);
  const repositoriesApi = useMemo(() => client.repositories(org.slug, project.id), [client, org.slug, project.id]);
  const editingGit = editingNode !== null && editingNode.kind.startsWith("git.");
  const repositories = useResource(async () => (editingGit ? repositoriesApi.list() : []), [repositoriesApi, editingGit]);
  const recent = useResource(async () => (opened && canInspect ? api.runs(saved.id) : []), [api, saved.id, opened, canInspect]);
  const dirty = graph !== saved.graph || name.trim() !== saved.name;
  const canUndo = graphState.past.length > 0;
  const canRedo = graphState.future.length > 0;

  // Ctrl/Cmd+Z undoes graph edits; Ctrl/Cmd+Shift+Z or Ctrl+Y redoes. Text fields keep native undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!canWrite || busy || editingNode !== null || runOpen || confirmSave) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      const t = e.target as HTMLElement | null;
      if (t !== null && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canWrite, busy, editingNode, runOpen, confirmSave, undo, redo]);
  // One lookup for both the rendered preview and the fields of the packed JSON the popup lists.
  const editingPreview = editingNode === null ? undefined : previewOf(editingNode);

  async function save(): Promise<boolean> {
    setError(""); setBusy(true);
    try {
      const uploadedGraph = JSON.parse(await images.upload(JSON.stringify(graph))) as Graph;
      const next = await api.update(saved.id, { name, graph: uploadedGraph, revision: saved.revision });
      await cleanupRemovedProjectImages(filesApi, [JSON.stringify(saved.graph)], [JSON.stringify(next.graph)]);
      images.clear();
      setSaved(next); setName(next.name); dispatchGraph({ type: "reset", graph: next.graph });
      onSaved?.(next);
      return true;
    } catch (err) { setError(apiErrorMessage(err)); return false; }
    finally { setBusy(false); }
  }
  /**
   * The newest run that reached this node, as the popup's preview: the values it really had, read
   * on the clock that run started with, so `$now` shows what the prompt showed then.
   */
  function previewOf(node: GraphNode) {
    for (const run of recent.data ?? []) {
      const index = run.results.findIndex(r => r.nodeId === node.id);
      const step = run.results[index];
      if (step !== undefined && step.skipped !== true) {
        const at = run.startedAt ?? run.createdAt;
        // The previous executed step is `$json` for the expression preview, just as in the worker.
        const previous = run.results.slice(0, index).filter(r => r.skipped !== true).at(-1);
        let previousObject: Record<string, unknown> | undefined;
        if (previous !== undefined) {
          const raw = previous.outputs[JSON_INPUT];
          if (raw !== undefined) {
            try {
              const parsed: unknown = JSON.parse(raw);
              if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed))
                previousObject = parsed as Record<string, unknown>;
            } catch { /* fall through to named outputs */ }
          }
          previousObject ??= previous.outputs;
        }
        const scopeInputs: Record<string, string> = {};
        for (const [key, value] of Object.entries(previousObject ?? {})) scopeInputs[key] = textOfValue(value);
        if (previous !== undefined) scopeInputs[JSON_INPUT] = JSON.stringify(previousObject ?? {});
        Object.assign(scopeInputs, step.inputs);
        return {
          scope: expressionScope(scopeInputs, { now: at, today: at.slice(0, 10) }, upstreamOf(run.results.slice(0, index))),
          label: `Run #${run.number}`,
          results: run.results,
        };
      }
    }
    return undefined;
  }
  const iconButton = "grid size-9 shrink-0 cursor-pointer place-items-center rounded-md text-slate-600 hover:bg-slate-100 focus-visible:outline-indigo-500 dark:text-neutral-300 dark:hover:bg-neutral-800";
  return <div className="flex h-[calc(100dvh-3rem)] min-h-64 flex-col">
    <header className="flex shrink-0 items-center gap-1 border-b border-slate-200 bg-white px-2 py-2 dark:border-neutral-800 dark:bg-neutral-900 sm:gap-3 sm:px-4">
      <div className="min-w-0 flex-1">
        {renameStart !== null ? <input className={`${inputCls} max-w-sm`} aria-label="Pipeline name"
          autoFocus onFocus={e => e.target.select()} value={name} maxLength={120}
          onChange={e => setName(e.target.value)}
          onBlur={() => { setName(name.trim() || renameStart); setRenameStart(null); }}
          onKeyDown={e => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") { setName(renameStart); setRenameStart(null); }
          }} /> : <h1 className="truncate text-sm font-semibold">
          {canWrite ? <button className="inline-flex max-w-full cursor-text items-center gap-2 rounded-md px-1 py-2 hover:bg-slate-100 dark:hover:bg-neutral-800"
            title="Rename pipeline" aria-label={`Rename pipeline: ${name}`} disabled={busy} onClick={() => setRenameStart(name)}>
            <span className="truncate">{name}</span><RenameIcon aria-hidden="true" className="size-3 shrink-0 text-slate-500 dark:text-neutral-400" />
          </button> : name}
        </h1>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {canInspect && <Link to={runsPath} className={iconButton} title="View runs" aria-label="View runs">
          <CalendarIcon aria-hidden="true" className="size-4" />
        </Link>}
        {canWrite && <>
          <button type="button" className={`${iconButton} disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent dark:disabled:hover:bg-transparent`}
            title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!canUndo || busy} onClick={undo}>
            <UndoIcon aria-hidden="true" className="size-4" />
          </button>
          <button type="button" className={`${iconButton} disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent dark:disabled:hover:bg-transparent`}
            title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!canRedo || busy} onClick={redo}>
            <RedoIcon aria-hidden="true" className="size-4" />
          </button>
        </>}
        {canWrite && dirty && <button className={btnSecondary} title="Save changes" aria-label="Save changes" disabled={busy || !name.trim()} onClick={() => { setError(""); setConfirmSave(true); }}>
          <SaveIcon aria-hidden="true" className="size-4" /><span className="hidden sm:inline">{busy ? "Saving…" : "Save"}</span>
        </button>}
        {grants(ctx.permissions, "task:dispatch") && <button className={btnPrimary}
          title={saved.state === "disabled" ? "Pipeline is disabled" : dirty ? "Save changes before running" : "Run pipeline"}
          disabled={saved.state === "disabled" || dirty || busy} onClick={() => {
          try {
            executionOrder(saved.graph, true);
            setError(""); setRunOpen(true);
          } catch (err) { setError(apiErrorMessage(err)); }
        }}><RunIcon aria-hidden="true" className="size-4" />Run</button>}
      </div>
    </header>
    {error && !runOpen && <Alert variant="error">{error}</Alert>}
    <PipelineCanvas readOnly={!canWrite || busy || runOpen} graph={graph} setGraph={setGraph} boardApi={boardApi} boards={boardList}
      pipelineTools={pipelineToolCatalog} llmProviders={llmProviders.data} viewKey={`${project.id}:${initial.id}`}
      onNodeEdit={node => { setEditingNodeTool(null); setEditingNode(node); }}
      onToolEdit={(nodeId, toolKey) => {
        const node = graph.nodes.find(entry => entry.id === nodeId);
        if (node === undefined) return;
        setEditingNodeTool(toolKey);
        setEditingNode(node);
      }} />
    {runOpen && <RunDialog api={api} client={client} org={org} project={project} pipelineId={saved.id} revision={saved.revision}
      graph={saved.graph}
      onClose={() => setRunOpen(false)} onQueued={id => navigate(paths.pipelineRun(org.slug, project.productSlug, project.slug, saved.id, id))} />}
    {confirmSave && <Modal title="Save changes" onClose={() => { if (!busy) setConfirmSave(false); }}
      footer={<><button className={btnSecondary} disabled={busy} onClick={() => setConfirmSave(false)}>Cancel</button>
        <button className={btnPrimary} disabled={busy || !name.trim()}
          onClick={() => void save().then(ok => { if (ok) setConfirmSave(false); })}>
          {busy ? "Saving…" : "Save changes"}</button></>}>
      <p>Saves “{name.trim() || "Untitled"}” — name and graph — as a new revision.
        New runs use the updated flow; existing runs keep their snapshot.</p>
      {error !== "" && <div className="mt-3"><Alert variant="error">{error}</Alert></div>}
    </Modal>}
    {editingNode !== null && <NodeEditorModal
      node={editingNode} actionResources={{ client, org: org.slug, project: project.id }} images={images}
      pipelines={api} pipelineId={saved.id}
      initialEditingTool={editingNodeTool ?? undefined}
      boardApi={boardApi}
      boards={boardList}
      preview={editingPreview}
      upstream={upstreamGroups(graph, editingNode, editingPreview)}
      loopVariables={loopVariablesFor(graph, editingNode)}
      dockerBuilds={upstreamNodes(graph, editingNode.id)
        .filter(entry => entry.kind === "docker.build")
        .map(entry => ({ id: entry.id, label: entry.label }))}
      pipelineTools={pipelineToolCatalog}
      library={{
        items: library.data ?? [],
        create: async (name, text) => { await templateApi.create({ name, text }); library.reload(); },
      }}
      repositories={repositories.data ?? []}
      repositoriesLoading={editingGit && repositories.data === undefined && repositories.error === null}
      repositoriesError={repositories.error}
      loops={graph.nodes
        .filter(entry => entry.kind === "loop.while" && entry.id !== editingNode.id)
        .map(entry => ({ id: entry.id, label: entry.label }))}
      llmProviders={llmProviders.data}
      llmProvidersError={llmProviders.error}
      onClose={() => { setEditingNode(null); setEditingNodeTool(null); }}
      onSave={patch => {
        const id = editingNode.id;
        const ports = editingNode.kind === "switch" ? flowOutputs({ ...editingNode, ...patch }) : undefined;
        setGraph(g => ({
          ...g,
          nodes: g.nodes.map(n => n.id === id ? { ...n, ...patch } : n),
          edges: ports ? g.edges.filter(e => e.from !== id || ports.includes(e.fromPort ?? "")) : g.edges,
        }));
        setEditingNode(null);
        setEditingNodeTool(null);
      }} />}
  </div>;
}

/** Fields a node popup can edit; explicit undefined clears a stored value. */
type NodePatch = {
  actionForm?: ActionForm | undefined;
  actionInputs?: Record<string, ActionInputConfig> | undefined;
  preventManualChanges?: boolean | undefined;
  watchApproval?: string | undefined;
  approvalMode?: ApprovalMode | undefined;
  reviewItems?: ReviewItemConfig[] | undefined;
  watchField?: string | undefined;
  label: string;
  loopId?: string | undefined;
  boardId?: string | undefined;
  boardEntryId?: string | undefined;
  events?: TicketTrigger[] | undefined;
  typeIds?: string[] | undefined;
  statusIds?: string[] | undefined;
  condition?: BranchCondition | undefined;
  compareType?: BranchCompareType | undefined;
  switchCases?: SwitchCase[] | undefined;
  compareText?: DynamicText | undefined;
  command?: DynamicText | undefined;
  cwd?: string | undefined;
  maxOutputBytes?: number | undefined;
  failOnNonZero?: boolean | undefined;
  requiresDind?: boolean | undefined;
  method?: HttpMethod | undefined;
  failOnError?: boolean | undefined;
  followRedirects?: boolean | undefined;
  noCache?: boolean | undefined;
  pull?: boolean | undefined;
  network?: DockerNetworkMode | undefined;
  workspaceAccess?: DockerWorkspaceAccess | undefined;
  repositoryMode?: "list" | "text" | "expression" | undefined;
  repository?: string | undefined;
  branch?: string | undefined;
  diffMode?: GitDiffMode | undefined;
  message?: DynamicText | undefined;
  providerId?: string | undefined;
  model?: string | undefined;
  outputMode?: "text" | "fields" | undefined;
  retries?: number | undefined;
  prompt?: DynamicText | undefined;
  systemPrompt?: DynamicText | undefined;
  temperature?: number | undefined;
  reasoningEffort?: ReasoningEffort | undefined;
  timeoutSeconds?: number | undefined;
  fields?: TriggerField[] | undefined;
  jsonFields?: JsonField[] | undefined;
  arrayFields?: JsonField[] | undefined;
  tools?: ToolKind[] | undefined;
  pipelineTools?: string[] | undefined;
  toolSettings?: ToolSettings | undefined;
  maxSteps?: number | undefined;
  maxMessages?: number | undefined;
  rootDirectory?: string | undefined;
  logRawHttp?: boolean | undefined;
  maxIterations?: number | undefined;
  logLevel?: LogLevel | undefined;
  memoryRequirements?: MemoryRequirement[] | undefined;
  inputValues?: Record<string, DynamicText> | undefined;
  inputModes?: Record<string, "list" | "text" | "expression"> | undefined;
};

const DATA_FIELD_TYPES = PORT_TYPES.filter(type => type !== "markdown" && type !== "approval_items");
const FIELD_TYPE_LABELS: Record<PortType, string> = {
  text: "Text", markdown: "Text (markdown)", number: "Number", boolean: "Yes / no",
  image: "Image", date: "Date", json: "JSON", enum: "Enum", array: "Array", approval_items: "Human Approval Items",
};
const STRUCTURED_ITEM_LABELS: Record<StructuredItemType, string> = {
  ...FIELD_TYPE_LABELS, json: "Any JSON", object: "Object",
};
const FIELD_NAME = /^[a-zA-Z0-9_-]{1,80}$/;

function cleanEnumOptions(options: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const option of options ?? []) {
    const text = option.trim();
    if (text !== "" && !out.includes(text)) out.push(text);
  }
  return out;
}

function cleanItemSchema(item: JsonFieldItem): JsonFieldItem {
  const description = item.description?.trim();
  const base: JsonFieldItem = { type: item.type, ...(description ? { description } : {}) };
  if (item.type === "approval_items" && item.approval) return { ...base, approval: item.approval };
  if (item.type === "enum") return { ...base, options: cleanEnumOptions(item.options) };
  if (item.type === "array" && item.items !== undefined) return { ...base, items: cleanItemSchema(item.items) };
  if (item.type === "object") return { ...base, fields: (item.fields ?? []).map(cleanJsonField) };
  return base;
}

function cleanJsonField(field: JsonField): JsonField {
  const description = field.description?.trim();
  return {
    id: field.id, name: field.name, type: field.type,
    ...(description ? { description } : {}),
    ...(field.type === "approval_items" && field.approval ? { approval: field.approval } : {}),
    ...(field.type === "enum" ? { options: cleanEnumOptions(field.options) } : {}),
    ...(field.type === "array" && field.items !== undefined ? { items: cleanItemSchema(field.items) } : {}),
  };
}

/**
 * The named fields of the object a node's `json` port carries, so the popup can list them as
 * `$json.title` instead of leaving the whole object opaque. The newest run supplies the real keys
 * and values; before the first run a wired **Combine fields** node supplies the names it will pack.
 * With no `json` wire there is no packed object to describe — `$json` is just the node's inputs.
 */
/** The value kind behind a parsed JSON value, so the panel can badge it like a port. */
function valueKind(value: unknown): PortType {
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return "number";
  if (typeof value === "boolean") return "boolean";
  return value !== null && typeof value === "object" ? "json" : "text";
}

function loopVariablesFor(graph: Graph, node: GraphNode): string[] {
  const names = new Set<string>();
  try {
    const { owners } = analyzeLoops(graph);
    const seen = new Set<string>();
    for (let id = owners.get(node.id); id && !seen.has(id); id = owners.get(id)) {
      seen.add(id);
      const kind = graph.nodes.find(n => n.id === id)?.kind;
      if (kind === "loop.for") for (const name of ["item", "index", "state", "items", "results"]) names.add(name);
      if (kind === "loop.while") for (const name of ["value", "iterations"]) names.add(name);
    }
  } catch { /* An unfinished loop can have conflicting branches while wiring. */ }
  return [...names];
}

/** Nodes that run before `nodeId` in the flow's step-by-step execution order. */
function upstreamNodes(graph: Graph, nodeId: string): GraphNode[] {
  let order: GraphNode[];
  try { order = executionOrder(graph, false); } catch { order = graph.nodes; }
  const index = order.findIndex(node => node.id === nodeId);
  if (index >= 0) return order.slice(0, index).filter(node => node.id !== nodeId);
  return order.filter(node => node.id !== nodeId);
}

/**
 * What an earlier node can be read as in a template: `$('Label').json` and the object's fields,
 * with the values the newest run produced (before a run, the ports the node declares). This is what
 * makes the data in every step visible without wiring it again.
 */
function upstreamGroups(
  graph: Graph, node: GraphNode, preview: { results?: NodeResult[] } | undefined
): NodeInputGroup[] {
  return upstreamNodes(graph, node.id).map(source => {
    const step = preview?.results?.find(result => result.nodeId === source.id);
    const outputs = step?.outputs ?? {};
    const quote = (label: string) => JSON.stringify(label);
    const ref = (path: string) => `$(${quote(source.label)})${path}`;
    const property = (key: string) => /^[a-zA-Z_$][\w$]*$/.test(key) ? `.${key}` : `[${quote(key)}]`;
    // The group header already names the node, so entries show only the path they add to it.
    let packed: Record<string, unknown> | undefined;
    const raw = outputs[JSON_INPUT];
    if (raw !== undefined) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed))
          packed = parsed as Record<string, unknown>;
      } catch { /* keep the named ports */ }
    }
    const named = nodeOutputs(source).filter(key => key !== JSON_INPUT);
    // An old run may predate new system outputs, input fields or a model's current output schema.
    const useDeclared = source.kind === "trigger" || source.kind === "llm" || source.kind === "agent";
    const keys = packed !== undefined && !useDeclared ? Object.keys(packed) : named;
    // The object's own keys fold out under `.json`, the way a JSON viewer shows them.
    const children: NodeInputEntry[] = keys.map(key => ({
      name: `${source.label}.json.${key}`, label: key, insert: `{{ ${ref(`.json${property(key)}`)} }}`,
      value: packed !== undefined && Object.hasOwn(packed, key) ? textOfValue(packed[key]) : outputs[key],
      type: packed !== undefined && !useDeclared ? valueKind(packed[key]) : portType(source, key),
    }));
    const jsonEntry: NodeInputEntry = {
      name: `${source.label}.json`, label: ".json", insert: `{{ ${ref(".json")} }}`, type: "json",
      value: raw === undefined ? undefined : clipText(raw),
      ...(children.length === 0 ? {} : { children }),
    };
    const entries: NodeInputEntry[] = [jsonEntry];
    // A node with one named output reads naturally without the object (`$('LLM Call').text`).
    const userOutputs = source.kind === "trigger" ? named.filter(key => !isPipelineInputSystemField(key)) : named;
    if (userOutputs.length === 1) {
      const key = userOutputs[0]!;
      entries.push({
        name: `${source.label}.${key}`, label: property(key), insert: `{{ ${ref(property(key))} }}`,
        value: outputs[key], type: portType(source, key),
      });
    }
    const UpIcon = NODE_ICONS[source.kind]!;
    const previous = graph.edges.some(edge => edge.from === source.id && edge.to === node.id);
    return { title: source.label, icon: <UpIcon className="size-3.5" aria-hidden="true" />, entries, previous };
  });
}

const clipText = (text: string): string => (text.length > 120 ? `${text.slice(0, 120)}…` : text);

/** Tick or untick one entry of a filter list. */
const toggleId = <T,>(list: T[], value: T): T[] => (list.includes(value) ? list.filter(v => v !== value) : [...list, value]);

/** Labels for the HTTP request node's three configured fields. */
const HTTP_REQUEST_INPUT_LABELS: Record<string, string> = { url: "URL", headers: "Headers", body: "Body" };
const APPROVAL_FORMAT_LABELS: Record<ReviewItemConfig["format"], string> = {
  markdown: "Markdown", text: "Plain text", choice: "Choice (answer options)", json: "JSON",
  image: "Project image", artifact: "File / artifact",
};
const APPROVAL_ITEM_PLACEHOLDERS: Record<string, string> = {
  key: "{{ $item.key }}", name: "{{ $item.name }}", value: "{{ $item.value }}",
  options: "Comma-separated choices or a JSON string array — required for Choice format",
};

/** Double-click popup: rename any node, configure LLM, branch, triggers and run-field behaviour. */
function inputLabel(port: string): string {
  const labels: Record<string, string> = {
    input1: "Input", input2: "Compare with",
    reviewCollection: "Review items (JSON array)", suggestion: "Suggested related changes (optional)",
    ticketId: "Ticket", boardId: "Board ID", statusId: "Status", typeId: "Type",
    systemPrompt: "System prompt", compareText: "Comparison value",
    dockerfile: "Dockerfile path", context: "Build context", tag: "Image tag",
    buildArgs: "Build arguments", target: "Build target", image: "Image",
    workdir: "Working directory", env: "Environment variables",
    destination: "Clone destination", body: "Comment",
    sourceBranch: "Source branch", targetBranch: "Target branch",
    fieldKey: "Field key", fieldValue: "Field value", expectedRevision: "Expected field revision",
    options: "Allowed values", fields: "Field definitions", text: "Options text",
    inputNode: "Input node", pipelineId: "Pipeline",
    waitSeconds: "Timeout (seconds)", readText: "Read text content", metadata: "Metadata (JSON)",
  };
  if (labels[port] !== undefined) return labels[port]!;
  const spaced = port.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function inputPlaceholder(port: string): string | undefined {
  const hints: Record<string, string> = {
    input1: "{{ $json.text }}",
    approvalKey: "feature-planning", approvalTitle: "Review feature plan", revisedValue: "{{ $json.text }}",
    reviewCollection: '{{ $json.items }}', suggestion: "Suggest other items the reviewer might want to reopen.",
    input2: "{{ $json.title }}",
    text: "{{ $json.text }}",
    items: "{{ $json.tasks }}",
    tools: "{{ $('Tools').json }}",
    ticketId: "{{ $json.ticketId }}",
    first: "{{ $json.title }}",
    second: "{{ $json.description }}",
    value: "{{ $json }}",
    destination: "Blank or . = run home; e.g. repo or services/api",
    sourceBranch: "Current workspace branch", targetBranch: "Repository default branch",
    inputNode: "Pipeline input node ID or label", expectedRevision: "{{ $json.fieldRevision }}",
    key: "e.g. test-report", version: "Latest", path: "reports/results.json", waitSeconds: "900",
    metadata: '{"commit": "..."}', fieldValue: "Choose or enter a value",
    fieldKey: "e.g. priority",
    body: "e.g. {{ $json.summary }}",
    seconds: "60 — max 3600",
  };
  return hints[port];
}

function nodeInputPlaceholder(node: GraphNode, port: string): string {
  if (node.kind.startsWith("ticket.action_")) {
    const hints: Record<string, string> = {
      key: "fix-findings", label: "Fix findings", order: "10", description: "Optional tooltip",
      confirmation: "Optional message for the confirmation dialog",
    };
    if (hints[port]) return hints[port]!;
  }
  if (node.kind === "approval.item") return APPROVAL_ITEM_PLACEHOLDERS[port] ?? "";
  if (node.kind === "loop.for" && port === "items") return "{{ $json.tasks }}";
  if (node.kind === "loop.for" && port === "start") return "Optional initial state (available as $state)";
  if (node.kind === "loop.result" && port === "value")
    return "Leave blank to collect the previous node’s JSON output, or use an expression";
  return inputPlaceholder(port) ?? "";
}

/** Double-click popup: edit the node's inputs, settings, triggers and run-field behaviour. */
const REASONING_EFFORT_LABELS: Record<ReasoningEffort, string> = {
  none: "Off", minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max",
};
const nodeFieldLabelCls = "flex items-baseline justify-between gap-2 text-[13px] font-medium text-slate-700 dark:text-neutral-200";
const nodeFieldHintCls = "text-[11px] font-normal tabular-nums text-slate-400 dark:text-neutral-500";
const nodeFieldHelpCls = "mt-1.5 block text-xs leading-5 text-slate-500 dark:text-neutral-400";
const MODEL_NODE_TABS = [
  { key: "prompt", label: "Prompt" },
  { key: "output", label: "Output" },
  { key: "model", label: "Model settings" },
  { key: "log", label: "Log" },
] as const;
type ModelNodeTab = typeof MODEL_NODE_TABS[number]["key"];

function NodeEditorModal({ node, actionResources, images, pipelines, pipelineId, initialEditingTool, boardApi, boards, preview, upstream, loopVariables, dockerBuilds, pipelineTools, library, repositories, repositoriesLoading, repositoriesError, loops, llmProviders, llmProvidersError, onClose, onSave }: {
  actionResources: ActionResources; images: ReturnType<typeof useDescriptionImages>; pipelines: Api; pipelineId: string;
  node: GraphNode; initialEditingTool?: string | undefined;
  boardApi: ReturnType<FlowistryClient["tickets"]>; boards: Board[];
  llmProviders: LlmProviderCatalog | undefined; llmProvidersError: string | null;
  repositories: Repository[]; repositoriesLoading: boolean; repositoriesError: string | null;
  loops: { id: string; label: string }[];
  /** Earlier Docker build nodes whose image output can feed a Docker run node. */
  dockerBuilds: { id: string; label: string }[];
  /** Project pipeline tools selectable on Agent nodes. */
  pipelineTools: readonly PipelineToolDefinition[];
  /** The node's last run, so a template can be shown filled with the values it really had. */
  preview: { scope: Record<string, string>; label: string; results?: NodeResult[] } | undefined;
  /** Results of the nodes that run before this one, read in a template as `$('Node')`. */
  upstream: NodeInputGroup[];
  loopVariables: string[];
  /** The project's saved snippets, offered by every template field. */
  library: { items: PromptTemplate[]; create: (name: string, text: string) => Promise<void> } | undefined;
  onClose: () => void; onSave: (patch: NodePatch) => void;
}) {
  const defaultName = nodeCatalog[node.kind]!.label;
  const [label, setLabel] = useState(node.label?.trim() || defaultName);
  const [events, setEvents] = useState<TicketTrigger[]>(node.events ?? []);
  const [watchField, setWatchField] = useState(node.watchField ?? "");
  const [watchApproval, setWatchApproval] = useState(node.watchApproval ?? "");
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>(node.approvalMode ?? "create");
  const [reviewItems, setReviewItems] = useState<ReviewItemConfig[]>(() =>
    node.reviewItems ?? (node.kind === "approval.request" ? [newReviewItem(1)] : []));
  const isFields = node.kind.startsWith("fields.") || node.kind === "ticket.fields_changed";
  const [actionForm, setActionForm] = useState<ActionForm>(() => actionFormSchema.parse(node.actionForm ?? {}));
  const [actionInputs, setActionInputs] = useState<Record<string, ActionInputConfig>>(() => ({ ...(node.actionInputs ?? {}) }));
  const actionNode = node.kind.startsWith("ticket.action_");
  const selectsPipeline = node.kind === "pipeline.execute" || node.kind === "ticket.action_add";
  const isHandoff = actionNode || isFields || node.kind.startsWith("artifact.") || node.kind === "pipeline.execute"
    || node.kind.startsWith("approval.") || node.kind === "ticket.link_run";
  const definitions = useResource(async () => isFields ? (await boardApi.fieldSettings()).fields.filter(f => !f.archived) : [], [boardApi, isFields]);
  const actionPipelines = useResource(async () => node.kind === "ticket.action_add"
    ? (await pipelines.list()).filter(p => p.state === "enabled") : [], [pipelines, node.kind]);
  const callTargets = useResource(async () => {
    if (node.kind !== "pipeline.execute") return [];
    const summaries = (await pipelines.list()).filter(p => p.id !== pipelineId && p.state === "enabled");
    return Promise.all(summaries.map(p => pipelines.get(p.id)));
  }, [pipelines, pipelineId, node.kind]);
  const [typeIds, setTypeIds] = useState<string[]>(node.typeIds ?? []);
  const [statusIds, setStatusIds] = useState<string[]>(node.statusIds ?? []);
  const [providerId, setProviderId] = useState(node.providerId ?? "");
  const [model, setModel] = useState(node.model ?? "");
  const [prompt, setPrompt] = useState(() => repairPrompt(node.prompt));
  const [systemPrompt, setSystemPrompt] = useState(() => repairPrompt(node.systemPrompt));
  const [temperature, setTemperature] = useState(node.temperature?.toString() ?? "");
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort | "">(node.reasoningEffort ?? "");
  const [timeoutSeconds, setTimeoutSeconds] = useState(node.timeoutSeconds?.toString() ?? "");
  const [httpMethod, setHttpMethod] = useState<HttpMethod>(node.method ?? "GET");
  const [httpFailOnError, setHttpFailOnError] = useState(node.failOnError !== false);
  const [httpFollowRedirects, setHttpFollowRedirects] = useState(node.followRedirects !== false);
  const [command, setCommand] = useState<DynamicText | undefined>(node.command);
  const [commandCwd, setCommandCwd] = useState(node.cwd ?? "");
  const [gitMessage, setGitMessage] = useState<DynamicText | undefined>(node.message);
  const [gitRepository, setGitRepository] = useState(node.repository ?? "");
  const [gitRepositoryMode, setGitRepositoryMode] = useState<"list" | "text" | "expression">(() => {
    if (node.repositoryMode !== undefined) return node.repositoryMode;
    if (node.repository === undefined && node.inputValues?.repository !== undefined) return "expression";
    return node.kind === "git.merge" ? "list" : "text";
  });
  const [gitBranch, setGitBranch] = useState(node.branch ?? "");
  const [gitBranchMode, setGitBranchMode] = useState<"text" | "expression">(() =>
    node.branch === undefined && node.inputValues?.branch !== undefined ? "expression" : "text");
  const [gitDiffMode, setGitDiffMode] = useState<GitDiffMode>(node.diffMode ?? "working");
  const selectedRepositoryId = repositories.find(repo =>
    repo.id === gitRepository || repo.name.toLowerCase() === gitRepository.toLowerCase())?.id ?? gitRepository;
  const [maxOutputBytes, setMaxOutputBytes] = useState(node.maxOutputBytes?.toString() ?? "");
  const [failOnNonZero, setFailOnNonZero] = useState(node.failOnNonZero !== false);
  const [requiresDind, setRequiresDind] = useState(node.requiresDind === true);
  const canLockTicket = isTicketSource(node.kind) || node.kind === "ticket.link_run";
  const [preventManualChanges, setPreventManualChanges] = useState(nodePreventsManualChanges(node));
  const [dockerNoCache, setDockerNoCache] = useState(node.noCache === true);
  const [dockerPull, setDockerPull] = useState(node.pull === true);
  const [dockerNetwork, setDockerNetwork] = useState<DockerNetworkMode>(node.network ?? "host");
  const [dockerWorkspaceAccess, setDockerWorkspaceAccess] = useState<DockerWorkspaceAccess>(node.workspaceAccess ?? "rw");
  const [condition, setCondition] = useState<BranchCondition>(node.condition ?? "notBlank");
  const [compareType, setCompareType] = useState<BranchCompareType>(node.compareType ?? "text");
  const [switchCases, setSwitchCases] = useState<SwitchCase[]>(node.switchCases ?? []);
  const [compareText, setCompareText] = useState<DynamicText | undefined>(() =>
    node.kind === "branch" ? node.inputValues?.input2 ?? node.compareText : node.compareText);
  const [fields, setFields] = useState<TriggerField[]>(() => triggerFields(node).map(f => ({ ...f })));
  const [jsonFields, setJsonFields] = useState<JsonField[]>(() => (node.jsonFields ?? []).map(f => ({ ...f })));
  const modelNode = node.kind === "llm" || node.kind === "agent";
  const [llmOutputMode, setLlmOutputMode] = useState<"text" | "fields">(
    () => modelNode && llmUsesFields(node) ? "fields" : "text");
  const [llmRetries, setLlmRetries] = useState(node.retries?.toString() ?? "");
  const [modelTab, setModelTab] = useState<ModelNodeTab>("prompt");
  const [logRawHttp, setLogRawHttp] = useState(node.logRawHttp !== false);
  const [schemaOpen, setSchemaOpen] = useState(false);
  const [arrayFields, setArrayFields] = useState<JsonField[]>(() => (node.arrayFields ?? []).map(f => ({ ...f })));
  const [tools, setTools] = useState<ToolKind[]>(() => node.tools ?? []);
  const [pipelineToolIds, setPipelineToolIds] = useState<string[]>(() => node.pipelineTools ?? []);
  const [toolSettings, setToolSettings] = useState<ToolSettings>(() => ({ ...(node.toolSettings ?? {}) }));
  const [toolPicker, setToolPicker] = useState<{ tool?: string } | null>(() =>
    initialEditingTool !== undefined ? { tool: initialEditingTool } : null);
  const [logLevel, setLogLevel] = useState<LogLevel>(node.logLevel ?? "info");
  const [maxSteps, setMaxSteps] = useState(node.maxSteps?.toString() ?? "");
  const [maxMessages, setMaxMessages] = useState(node.maxMessages?.toString() ?? "");
  const [rootDirectory, setRootDirectory] = useState(node.rootDirectory ?? "");
  const [maxIterations, setMaxIterations] = useState(node.maxIterations?.toString() ?? "");
  const [loopId, setLoopId] = useState(node.loopId ?? "");
  const boardConfig = isBoardLookup(node.kind) ? "lookup" : isTicketSource(node.kind) ? "trigger" : null;
  const [boardConfigId, setBoardConfigId] = useState(node.boardId ?? "");
  const [requirements, setRequirements] = useState<MemoryRequirement[]>(
    () => node.memoryRequirements ?? [...DEFAULT_MEMORY_REQUIREMENTS]);
  const [inputValues, setInputValues] = useState<Record<string, DynamicText>>(() => {
    const values = { ...node.inputValues };
    for (const port of ["description", ...(node.kind === "ticket.comment" ? ["body"] : []),
      ...(node.kind === "fields.set" ? ["fieldValue"] : [])]) {
      if (values[port]) values[port] = repairPrompt(values[port])!;
    }
    return values;
  });
  const actionTargetId = node.kind === "ticket.action_add" && !isTemplate(inputValues.pipelineId)
    ? actionPipelines.data?.find(p => p.id === fieldText(inputValues.pipelineId))?.id : undefined;
  const actionTarget = useResource(async () => actionTargetId ? pipelines.get(actionTargetId) : null, [pipelines, actionTargetId]);
  const pickedTarget = actionTarget.data?.id === actionTargetId ? actionTarget.data : undefined;
  const actionInput = useMemo(() => {
    if (!pickedTarget || isTemplate(inputValues.inputNode)) return undefined;
    try { return resolveInputNodeRef(pickedTarget.graph, fieldText(inputValues.inputNode)); }
    catch { return undefined; }
  }, [pickedTarget, inputValues.inputNode]);
  const [inputModes, setInputModes] = useState<Record<string, "list" | "text" | "expression">>(
    () => ({ ...(node.inputModes ?? {}) }));
  function setInputValue(port: string, value: DynamicText | undefined) {
    setInputValues(current => {
      const next = { ...current };
      if (value === undefined) delete next[port];
      else next[port] = value;
      return next;
    });
  }
  function changeInputMode(port: string, mode: "list" | "text" | "expression") {
    setInputModes(current => ({ ...current, [port]: mode }));
    const value = inputValues[port];
    if (mode === "expression") {
      if (value !== undefined && !isTemplate(value)) {
        const text = fieldText(value);
        setInputValue(port, text === "" ? undefined : { text, dynamic: true });
      }
    } else if (value !== undefined && isTemplate(value)) {
      const text = fieldText(value);
      setInputValue(port, text === "" ? undefined : text);
    }
  }
  function changeRepositoryMode(mode: "list" | "text" | "expression") {
    setGitRepositoryMode(mode);
    if (mode !== "expression") setInputValue("repository", undefined);
  }
  const Icon = NODE_ICONS[node.kind]!;
  const branchTests = branchConditionsFor(compareType);
  const general = node.kind === "ticket.any";
  const draft: GraphNode = modelNode
    ? { ...node, prompt, systemPrompt, inputValues, outputMode: llmOutputMode, jsonFields }
    : node.kind === "approval.request" ? { ...node, approvalMode, reviewItems, inputValues }
    : node.kind === "command" ? { ...node, command, inputValues }
    : node.kind === "git.commit" || node.kind === "log" || node.kind === "pipeline.fail" ? { ...node, message: gitMessage, inputValues }
    : node.kind === "branch" || node.kind === "loop.while" ? { ...node, condition, compareText, inputValues }
    : node.kind === "switch" ? { ...node, switchCases, compareType, inputValues }
      : node.kind === "combine" || node.kind === "pipeline.output" ? { ...node, jsonFields, inputValues }
        : node.kind === "array" ? { ...node, arrayFields, inputValues }
          : node.kind === "tools" ? { ...node, tools, inputValues }
            : node.kind === "memory" ? { ...node, memoryRequirements: requirements, inputValues } : { ...node, inputValues };
  const dynamicFieldList = dynamicFieldsOf(draft);
  const dockerInputPorts = node.kind === "docker.build"
    ? ["dockerfile", "context", "tag", "buildArgs", "target"]
    : node.kind === "docker.run" ? ["image", "command", "workdir", "env"] : [];
  const httpInputPorts = node.kind === "http.request" ? ["url", "headers", "body"] : [];
  const isGit = nodeCatalog[node.kind]!.group === "git";
  const hasGitBranch = isGit && configurableInputs(draft).includes("branch");
  const gitBranchInputs = node.kind === "git.merge" ? ["sourceBranch", "targetBranch"]
    : node.kind === "git.clone" ? ["sourceBranch"] : [];
  // Every declared input not already covered by a named template field gets a text/expression field.
  const genericInputs = [...new Set(configurableInputs(draft))].filter(port =>
    !(node.kind === "approval.request" && (port.startsWith("review_") || port === "reviewCollection"))
    && !(node.kind === "branch" && (port === "input1" || port === "input2"))
    && node.kind !== "switch"
    && !dynamicFieldList.some(field => field.key === port)
    && !dockerInputPorts.includes(port)
    && !httpInputPorts.includes(port)
    && !((node.kind === "loop.for" || node.kind === "loop.while") && port === "next")
    && !(isGit && (port === "repository" || port === "branch" || gitBranchInputs.includes(port))));
  // Every node popup offers the available-inputs and rendered panels; nodes with expression fields
  // gain the full three-column layout, and field-less nodes still show what earlier steps produced.
  const writable = true;
  const gitExpressionKey = isGit
    ? (gitRepositoryMode === "expression" ? "in:repository" : gitBranchMode === "expression" ? "in:branch"
      : gitBranchInputs.length > 0 ? "in:sourceBranch" : undefined)
    : undefined;
  const [activeKey, setActiveKey] = useState<string>(node.kind === "branch" || node.kind === "switch" ? "in:input1"
    : dynamicFieldList[0]?.key
      ?? (genericInputs[0] ? `in:${genericInputs[0]}`
        : httpInputPorts[0] ? `in:${httpInputPorts[0]}`
          : dockerInputPorts[0] ? `in:${dockerInputPorts[0]}` : gitExpressionKey ?? "json"));
  const inserters = useRef<Partial<Record<string, ((token: string) => void) | undefined>>>({});
  const ownEntries: NodeInputEntry[] = [
    { name: JSON_INPUT, label: "previous output ($json)", value: preview?.scope["$json"], type: "json" },
    { name: "now", label: "$now", value: preview?.scope["$now"], type: "date" },
    { name: "today", label: "$today", value: preview?.scope["$today"], type: "date" },
    ...loopVariables.map(name => ({ name, value: preview?.scope[`$${name}`] })),
  ];
  const inputGroups: NodeInputGroup[] = [
    { title: "General", icon: <CalendarIcon className="size-3.5" aria-hidden="true" />, entries: ownEntries },
    ...upstream,
  ];
  // Clicking an input writes into the field that was focused last, the first one by default.
  const activeActionInput = activeKey.startsWith("actionInput:")
    ? actionInputs[activeKey.slice("actionInput:".length)] : undefined;
  const activeValue: DynamicText | undefined = activeKey.startsWith("in:")
    ? inputValues[activeKey.slice(3)]
    : activeActionInput !== undefined
      ? activeActionInput.mode === "expression" ? { text: activeActionInput.value, dynamic: true } : activeActionInput.value
      : activeKey === "compareText" ? compareText
      : activeKey === "systemPrompt" ? systemPrompt
        : activeKey === "command" ? command
          : activeKey === "message" ? gitMessage : prompt;
  const addsAction = node.kind === "ticket.action_add";
  const params: TriggerField[] = actionInput
    ? triggerFields(actionInput).filter(f => !actionContextFields.includes(f.name)) : [];
  const previewFields = [
    ...(addsAction ? params.flatMap(field => {
      const config = actionInputs[field.name];
      return config ? [{
        label: `Action input: ${field.name}`,
        value: { text: config.value, dynamic: config.mode === "expression" } as DynamicText,
      }] : [];
    }) : []),
    ...(node.kind === "switch" ? [
      { label: "Value to check", value: inputValues.input1 },
      ...switchCases.map(item => ({ label: item.id, value: inputValues[item.id] })),
    ] : []),
    ...(node.kind === "approval.request" && approvalMode === "create"
      ? reviewItems.map(item => ({ label: item.name, value: inputValues[reviewPort(item)] })) : []),
    ...(node.kind === "approval.request" && approvalMode === "collection"
      ? [{ label: inputLabel("reviewCollection"), value: inputValues.reviewCollection }] : []),
    ...gitBranchInputs.map(port => ({ label: inputLabel(port), value: inputValues[port] })),
    ...genericInputs.map(port => ({
      label: inputLabel(port),
      value: selectsPipeline && port === "inputNode"
        ? inputNodePreviewValue() : inputValues[port],
    })),
    ...(node.kind === "branch"
      ? [
          { label: "Value to check", value: inputValues.input1 },
          ...(!isUnaryBranch(condition) ? [{ label: "Compare with", value: compareText }] : []),
        ]
      : node.kind === "http.request"
        ? httpInputPorts.map(port => ({ label: HTTP_REQUEST_INPUT_LABELS[port] ?? inputLabel(port), value: inputValues[port] }))
      : node.kind === "docker.build" || node.kind === "docker.run"
        ? dockerInputPorts.map(port => ({ label: inputLabel(port), value: inputValues[port] }))
        : node.kind === "llm" || node.kind === "agent"
          ? [
              ...(node.kind === "agent" && rootDirectory.trim() !== ""
                ? [{ label: "Root directory", value: rootDirectory.trim() }] : []),
              { label: "System prompt", value: systemPrompt }, { label: "Prompt", value: prompt },
            ]
          : node.kind === "command"
            ? [{ label: "Command", value: command }]
            : node.kind === "git.commit"
              ? [{ label: "Commit message", value: gitMessage }]
              : node.kind === "log" || node.kind === "pipeline.fail"
                ? [{ label: "Message", value: gitMessage }]
                : node.kind === "loop.while"
                  ? [{ label: "Compare with", value: compareText }]
                  : []),
  ];
  const boardsKey = boards.map(board => board.id).join(",");
  const boardTypes = useResource(async () => {
    if (!general) return [];
    if (boardConfigId !== "") return boardApi.types(boardConfigId);
    if (boards.length === 0) return [];
    const groups = await Promise.all(boards.map(async board => ({ board, rows: await boardApi.types(board.id) })));
    return groups.flatMap(({ board, rows }) => rows.map(type => ({
      ...type, name: boards.length > 1 ? `${board.name}: ${type.name}` : type.name,
    })));
  }, [boardApi, general, boardConfigId, boardsKey]);
  const boardStatuses = useResource(async () => {
    if (!general) return [];
    if (boardConfigId !== "") return boardApi.statuses(boardConfigId);
    if (boards.length === 0) return [];
    const groups = await Promise.all(boards.map(async board => ({ board, rows: await boardApi.statuses(board.id) })));
    return groups.flatMap(({ board, rows }) => rows.map(status => ({
      ...status, name: boards.length > 1 ? `${board.name}: ${status.name}` : status.name,
    })));
  }, [boardApi, general, boardConfigId, boardsKey]);
  const needsTicketLists = actionNode || node.kind === "ticket.edit" || node.kind === "ticket.details" || node.kind === "ticket.link_run"
    || (node.kind === "approval.request" && approvalMode !== "revise")
    || node.kind.startsWith("fields.") || node.kind.startsWith("artifact.")
    || node.kind === "ticket.comments" || node.kind === "ticket.comment";
  const createsTicket = node.kind === "ticket.create";
  const createBoard = createsTicket && !isTemplate(inputValues.boardId) ? fieldText(inputValues.boardId).trim() : "";
  const ticketOptions = useResource(async () => {
    if (!needsTicketLists && !createsTicket) return { tickets: [], types: [] as { id: string; name: string }[], statuses: [] as { id: string; name: string }[] };
    const targets = createBoard !== "" ? boards.filter(board => board.id === createBoard)
      : boards.length > 0 ? boards : [{ id: "", name: "" }];
    const [tickets, vocab] = await Promise.all([
      needsTicketLists ? Promise.all(targets.map(board => boardApi.list(board.id || undefined))).then(groups => groups.flat()) : [],
      Promise.all(targets.map(async board => {
        const [types, statuses] = await Promise.all([
          boardApi.types(board.id || undefined),
          boardApi.statuses(board.id || undefined),
        ]);
        return { board, types, statuses };
      })),
    ]);
    const multi = targets.length > 1;
    const nameOf = (boardName: string, name: string) => multi && boardName !== "" ? `${boardName}: ${name}` : name;
    return {
      tickets,
      types: vocab.flatMap(({ board, types }) => types.map(type => ({ id: type.id, name: nameOf(board.name, type.name) }))),
      statuses: vocab.flatMap(({ board, statuses }) => statuses.map(status => ({ id: status.id, name: nameOf(board.name, status.name) }))),
    };
  }, [boardApi, needsTicketLists, createsTicket, createBoard, boardsKey]);
  const ticketOptionsLoading = (needsTicketLists || createsTicket) && ticketOptions.data === undefined && ticketOptions.error === null;
  const selectedFieldKey = fieldText(inputValues.fieldKey)?.trim() ?? "";
  const selectedField = node.kind === "fields.set" && selectedFieldKey !== ""
    ? definitions.data?.find(field => field.key === selectedFieldKey) : undefined;
  /** Target pipelines named by the Pipeline input, used to populate the Input node list. */
  function matchedCallTargets(): Pipeline[] {
    if (node.kind === "ticket.action_add") return pickedTarget ? [pickedTarget] : [];
    const raw = fieldText(inputValues.pipelineId)?.trim() ?? "";
    if (raw === "" || isTemplate(inputValues.pipelineId)) return [];
    const tokens = raw.split(",").map(part => part.trim()).filter(Boolean);
    const matched: Pipeline[] = [];
    for (const token of tokens) {
      const matches = (callTargets.data ?? []).filter(p => p.id === token || p.name === token);
      if (matches.length === 1 && !matched.some(p => p.id === matches[0]!.id)) matched.push(matches[0]!);
    }
    return matched;
  }
  function inputNodeOptionList(): { id: string; label: string; caption?: string }[] {
    const targets = matchedCallTargets();
    if (targets.length !== 1) return [];
    const target = targets[0]!;
    const nodes = manualInputNodes(target.graph);
    const labelCounts = new Map<string, number>();
    for (const input of nodes) labelCounts.set(input.label, (labelCounts.get(input.label) ?? 0) + 1);
    return nodes.map(input => {
      const fieldNames = triggerFields(input).map(field => field.name);
      const disambiguate = (labelCounts.get(input.label) ?? 0) > 1 ? ` (${input.id})` : "";
      return {
        id: input.id, label: `${input.label}${disambiguate}`,
        caption: fieldNames.length > 0 ? `Fields: ${fieldNames.join(", ")}` : "Single text input",
      };
    });
  }
  function inputNodePreviewValue(): DynamicText | undefined {
    const value = inputValues.inputNode;
    if (value === undefined || isTemplate(value)) return value;
    const raw = fieldText(value)?.trim() ?? "";
    if (raw === "") return value;
    const targets = matchedCallTargets();
    if (targets.length !== 1) return value;
    try { return resolveInputNodeRef(targets[0]!.graph, raw).label; }
    catch { return value; }
  }
  function ticketListOptions(port: string): { id: string; label: string; caption?: string }[] | undefined {
    if (node.kind === "approval.item" && port === "format")
      return approvalFormats.map(format => ({ id: format, label: APPROVAL_FORMAT_LABELS[format] }));
    if (selectsPipeline && port === "pipelineId") return (callTargets.data ?? []).map(p => ({ id: p.id, label: p.name }));
    if (selectsPipeline && port === "inputNode") return inputNodeOptionList();
    if (node.kind === "pipeline.execute" && port === "mode") return [{ id: "wait", label: "Wait for completion" }, { id: "queue", label: "Queue and continue" }];
    if (isFields && port === "fieldKey") return (definitions.data ?? [])
      .filter(f => node.kind !== "fields.set" && node.kind !== "fields.clear" || f.pipeline)
      .map(f => ({ id: f.key, label: f.label, caption: `${f.key}, ${f.type}` }));
    if (node.kind === "fields.set" && port === "fieldValue" && selectedField?.type === "boolean")
      return [{ id: "true", label: "Yes" }, { id: "false", label: "No" }];
    if (node.kind === "fields.set" && port === "fieldValue" && selectedField?.type === "enum")
      return selectedField.options.map(option => ({ id: option, label: option }));
    if (isHandoff && port === "readText") return [{ id: "false", label: "No" }, { id: "true", label: "Yes" }];
    if (createsTicket && port === "boardId") return boards.map(board => ({ id: board.id, label: board.name }));
    if (!needsTicketLists && !createsTicket) return undefined;
    if (port === "ticketId") return (ticketOptions.data?.tickets ?? []).map(ticket => ({
      id: ticket.id, label: `#${ticket.number}`, caption: ticket.title,
    }));
    if (port === "statusId") return (ticketOptions.data?.statuses ?? []).map(status => ({ id: status.id, label: status.name }));
    if (port === "typeId") return (ticketOptions.data?.types ?? []).map(type => ({ id: type.id, label: type.name }));
    return undefined;
  }
  const providers = llmProviders?.providers ?? [];
  const defaultProvider = providers.find(provider => provider.id === llmProviders?.defaultProviderId);
  const selectedProvider = providerId === "" ? defaultProvider : providers.find(provider => provider.id === providerId);
  const models = selectedProvider?.models ?? [];
  const unavailableModel = model !== "" && !models.includes(model);

  function selectProvider(id: string) {
    setProviderId(id);
    const selected = id === "" ? defaultProvider : providers.find(provider => provider.id === id);
    setModel(current => selected?.models.includes(current) ? current : "");
  }
  const reservedField = node.kind === "trigger" ? fields.find(f => isPipelineInputSystemField(f.name)) : undefined;
  const badField = reservedField ?? fields.find(f => !FIELD_NAME.test(f.name))
    ?? (new Set(fields.map(f => f.name)).size === fields.length ? undefined : fields[fields.length - 1]);
  // The same rule for Combine fields, which are input ports rather than run fields.
  const badJsonField = jsonFields.find(f => !FIELD_NAME.test(f.name))
    ?? (new Set(jsonFields.map(f => f.name)).size === jsonFields.length ? undefined : jsonFields[jsonFields.length - 1]);
  const structuredProblem = modelNode && llmOutputMode === "fields" && jsonFields.length > 0
    ? structuredFieldsProblem(jsonFields, { label: node.label }) : null;
  const providerStrictSchema = modelNode && llmOutputMode === "fields" && jsonFields.length > 0
    && structuredProblem === null && buildStructuredJsonSchema(jsonFields) !== undefined;
  const retryHelp = `Extra attempts when structured output fails JSON parsing or nested field validation. Each retry includes the previous reply and the validation error. Strict JSON Schema is requested from the provider when every field has a concrete schema; otherwise Flowistry falls back to JSON mode.${node.kind === "agent" ? " Retries correct the final answer without running tools again." : ""}`;
  const badArrayField = arrayFields.find(f => !FIELD_NAME.test(f.name))
    ?? (new Set(arrayFields.map(f => f.name)).size === arrayFields.length ? undefined : arrayFields[arrayFields.length - 1]);
  const badRequirement = requirements.findIndex(requirement =>
    (requirement.type === "facts" && requirement.keys.length === 0)
    || (requirement.type === "page" && requirement.key.trim() === "")
    || (requirement.type === "search" && requirement.query.trim() === ""));
  const unresolved: string[] = [];
  function actionDraft(resolve: boolean): TicketAction {
    function read(port: string) {
      const value = inputValues[port];
      if (!resolve || !isTemplate(value)) return fieldText(value);
      const result = preview?.scope && previewTemplate(value, preview.scope);
      if (result?.ok) return result.text;
      unresolved.push(port);
      return "";
    }
    const iconName = read("icon");
    const colorName = read("color");
    const icon = ticketStatusIcons.find(i => i === iconName) ?? "zap";
    const color = ticketStatusColors.find(c => c === colorName) ?? "indigo";
    const repeat = read("repeat");
    const presetValues: Record<string, string> = {};
    for (const [name, config] of Object.entries(actionInputs)) {
      if (!params.some(field => field.name === name)) continue;
      if (!resolve || config.mode === "text") { presetValues[name] = config.value; continue; }
      const result = preview?.scope && previewTemplate({ text: config.value, dynamic: true }, preview.scope);
      if (result?.ok) presetValues[name] = result.text;
      else { unresolved.push(`param_${name}`); presetValues[name] = ""; }
    }
    return { ...blankAction, key: read("key"), label: read("label"), description: read("description"),
      confirmation: read("confirmation"), order: Number(read("order") || 10), pipelineId: read("pipelineId"),
      inputNodeId: read("inputNode"), form: actionForm, icon, color,
      ...(Object.keys(presetValues).length > 0 && { presetValues }),
      repeat: repeat === "once" || repeat === "until-success" ? repeat : "always" };
  }
  const draftAction = addsAction ? actionDraft(false) : blankAction;
  const resolvedAction = addsAction ? actionDraft(true) : blankAction;
  const sampleTickets = ticketOptions.data?.tickets ?? [];
  const resolvedTicket = addsAction && isTemplate(inputValues.ticketId) && preview?.scope
    ? previewTemplate(inputValues.ticketId, preview.scope) : null;
  const ticketRef = resolvedTicket?.ok ? resolvedTicket.text : fieldText(inputValues.ticketId);
  const selectedTicket = sampleTickets.find(t => ticketRef === t.id || ticketRef === String(t.number) || ticketRef === "#" + t.number);
  function patchAction(changes: Partial<TicketAction>) {
    if (changes.form) setActionForm(changes.form);
    if (changes.pipelineId !== undefined || changes.inputNodeId !== undefined) setActionInputs({});
    for (const [key, value] of Object.entries(changes)) {
      if (key === "form" || key === "presetValues") continue;
      const port = key === "inputNodeId" ? "inputNode" : key;
      setInputValue(port, value === "" ? undefined : String(value));
    }
  }
  const actionControl: ControlRenderer = (port, title, widget, selectable, { wrap = (field: ReactNode) => field, multiline = false } = {}) => {
    const mode = inputModes[port] ?? (isTemplate(inputValues[port]) ? "expression" : selectable ? "list" : "text");
    return <div className="min-w-0 space-y-1.5" key={port}>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className="font-medium">{title}</span>
        <div className="flex rounded-md bg-slate-100 p-0.5 dark:bg-neutral-800">
          {(["list", "text", "expression"] as const).filter(m => selectable || m !== "list").map(m =>
            <button type="button" className="cursor-pointer rounded px-2 py-1 text-[11px] capitalize text-slate-500 aria-pressed:bg-white aria-pressed:text-indigo-600 aria-pressed:shadow-sm dark:text-neutral-400 dark:aria-pressed:bg-neutral-700 dark:aria-pressed:text-indigo-300"
              key={m} aria-pressed={mode === m} onClick={() => changeInputMode(port, m)}>{m}</button>)}
        </div>
      </div>
      {wrap(mode === "expression" ? <DynamicField label={title} value={inputValues[port]}
        multiline={multiline} onChange={v => setInputValue(port, v)}
        library={library} expressionByDefault hideLabel hideModeSwitch placeholder={nodeInputPlaceholder(node, port)}
        onInsert={fn => { inserters.current[`in:${port}`] = fn; }} onFocusField={() => setActiveKey(`in:${port}`)} />
        : selectable && mode === "text" ? <input aria-label={title} className={inputCls}
          value={fieldText(inputValues[port])} onChange={e => setInputValue(port, e.target.value || undefined)} /> : widget)}
    </div>;
  };
  const renderActionInput = (field: TriggerField, config: ActionInputConfig,
    onChange: (config: ActionInputConfig) => void) => {
    const key = `actionInput:${field.name}`;
    const multiline = field.type === "markdown" || field.type === "text";
    if (config.mode === "expression") {
      return <DynamicField label={field.name} value={{ text: config.value, dynamic: true }}
        onChange={next => onChange({ mode: "expression", value: next === undefined ? "" : fieldText(next) })}
        multiline={multiline} rows={2} expressionByDefault hideLabel hideModeSwitch
        placeholder={`{{ $('Node').json.value }}`}
        onInsert={fn => { inserters.current[key] = fn; }} onFocusField={() => setActiveKey(key)} />;
    }
    inserters.current[key] = undefined;
    return multiline
      ? <textarea aria-label={`${field.name} value`} className={`${textareaCls} min-h-16 resize-y font-mono text-xs`}
          rows={2} maxLength={8000} value={config.value} placeholder={field.default ?? "Value passed when the action is clicked"}
          onChange={e => onChange({ mode: "text", value: e.target.value })} onFocus={() => setActiveKey(key)} />
      : <input aria-label={`${field.name} value`} className={inputCls} maxLength={8000} value={config.value}
          placeholder={field.default ?? "Value passed when the action is clicked"}
          onChange={e => onChange({ mode: "text", value: e.target.value })} onFocus={() => setActiveKey(key)} />;
  };
  const actionProblem = !addsAction ? undefined
    : !isTemplate(inputValues.key) && !actionKey.safeParse(draftAction.key).success ? "Enter a valid stable key."
    : !draftAction.label.trim() || !draftAction.pipelineId || !draftAction.inputNodeId ? "Choose a label, pipeline and entry point."
    : !isTemplate(inputValues.icon) && !!fieldText(inputValues.icon) && !ticketStatusIcons.some(i => i === fieldText(inputValues.icon)) ? "Choose a valid icon."
    : !isTemplate(inputValues.color) && !!fieldText(inputValues.color) && !ticketStatusColors.some(c => c === fieldText(inputValues.color)) ? "Choose a valid color."
    : !isTemplate(inputValues.order) && (!Number.isInteger(draftAction.order) || draftAction.order < 0 || draftAction.order > 9999) ? "Order must be between 0 and 9999."
    : !isTemplate(inputValues.pipelineId) && !isTemplate(inputValues.inputNode) && !actionInput ? "Choose an available entry point."
    : Object.entries(actionInputs).some(([name, config]) =>
        config.value.trim() === "" && params.some(field => field.name === name && field.required === true))
      ? "Required action inputs cannot be preset to an empty value."
    : undefined;
  const ticketInputError = actionProblem ?? (node.kind === "ticket.link_run" && !fieldText(inputValues.ticketId).trim()
    ? "Choose a ticket or provide its number or ID."
    : node.kind === "approval.request" ? reviewProblem(draft)
    : isApprovalTrigger(node.kind) && watchApproval && !approvalKey.safeParse(watchApproval).success ? "Enter a valid approval key." : null);
  const messageLimit = maxMessages.trim() === "" ? undefined : Number(maxMessages);
  const invalidMessageLimit = node.kind === "agent" && messageLimit !== undefined
    && (!Number.isSafeInteger(messageLimit) || messageLimit < MIN_AGENT_MESSAGE_LIMIT);
  const switchError = node.kind === "switch" ? switchProblem(switchCases, inputValues, true) : null;
  const modelOutputInvalid = modelNode && llmOutputMode === "fields" && (jsonFields.length === 0 || structuredProblem !== null);
  const invalid = invalidMessageLimit || !!ticketInputError || !!switchError || badField !== undefined || badArrayField !== undefined
    || (!modelNode && badJsonField !== undefined)
    || badRequirement !== -1
    || modelOutputInvalid;

  /** Switching value kind keeps a test that still applies and falls back to “equals”. */
  function changeCompareType(value: BranchCompareType) {
    setCompareType(value);
    if (!branchConditionsFor(value).includes(condition)) setCondition(isUnaryBranch(condition) ? condition : "equals");
  }

  function save() {
    const cleanedInputs: Record<string, DynamicText> = {};
    for (const [port, value] of Object.entries(inputValues)) {
      if ((node.kind === "approval.request" || node.kind === "switch") && !configurableInputs(draft).includes(port)) continue;
      if (node.kind === "ticket.action_add" && (port === "values" || port.startsWith("param_"))) continue;
      if (value !== undefined) cleanedInputs[port] = value;
    }
    const cleanedModes: Record<string, "list" | "text" | "expression"> = {};
    for (const [port, mode] of Object.entries(inputModes)) {
      if (node.kind === "approval.item" && (port === "required" || port === "allowCustomAnswer")) continue;
      if (inputValues[port] !== undefined || mode !== "list") cleanedModes[port] = mode;
    }
    const patch: NodePatch = {
      label: label.trim() || defaultName,
      loopId: loopId === "" ? undefined : loopId,
      inputValues: Object.keys(cleanedInputs).length === 0 ? undefined : cleanedInputs,
      inputModes: Object.keys(cleanedModes).length === 0 ? undefined : cleanedModes,
    };
    if (addsAction) {
      patch.actionForm = actionForm;
      const allowed = new Set(params.map(field => field.name));
      const cleanedActionInputs = Object.fromEntries(Object.entries(actionInputs)
        .filter(([name]) => actionInput === undefined || allowed.has(name))
        .map(([name, config]) => [name, { mode: config.mode, value: config.value.slice(0, 8000) }]));
      patch.actionInputs = Object.keys(cleanedActionInputs).length > 0 ? cleanedActionInputs : undefined;
    }
    if (canLockTicket) patch.preventManualChanges = preventManualChanges;
    if (isApprovalTrigger(node.kind)) patch.watchApproval = watchApproval.trim() || undefined;
    if (node.kind === "approval.request") {
      patch.approvalMode = approvalMode;
      patch.reviewItems = approvalMode === "create" ? reviewItems : undefined;
    }
    if (boardConfig !== null) {
      patch.boardId = boardConfigId === "" ? undefined : boardConfigId;
      if (boardConfig === "lookup" && boardConfigId !== (node.boardId ?? "")) patch.boardEntryId = undefined;
    }
    if (node.kind === "pipeline.fail") {
      patch.message = gitMessage;
      onSave(patch);
      return;
    }
    if (node.kind === "log" || node.kind === "log.value") {
      if (node.kind === "log") patch.message = gitMessage;
      patch.logLevel = logLevel === "info" ? undefined : logLevel;
      onSave(patch);
      return;
    }
    if (isGit) {
      patch.repositoryMode = gitRepositoryMode;
      if (gitRepositoryMode === "expression") {
        patch.repository = undefined;
      } else {
        patch.repository = gitRepository.trim() === "" ? undefined : gitRepository.trim();
        delete cleanedInputs.repository;
        patch.inputValues = Object.keys(cleanedInputs).length === 0 ? undefined : cleanedInputs;
      }
      if (hasGitBranch) {
        if (gitBranchMode === "expression") {
          patch.branch = undefined;
        } else {
          patch.branch = gitBranch.trim() === "" ? undefined : gitBranch.trim();
          delete cleanedInputs.branch;
          patch.inputValues = Object.keys(cleanedInputs).length === 0 ? undefined : cleanedInputs;
        }
      }
      if (node.kind === "git.commit") patch.message = gitMessage;
      if (node.kind === "git.diff") {
        patch.diffMode = gitDiffMode === "working" ? undefined : gitDiffMode;
        const bytes = maxOutputBytes.trim() === "" ? undefined : Number(maxOutputBytes);
        patch.maxOutputBytes = bytes !== undefined && Number.isFinite(bytes)
          ? Math.min(5_000_000, Math.max(256, Math.round(bytes))) : undefined;
      }
      onSave(patch);
      return;
    }
    if (node.kind === "docker.build" || node.kind === "docker.run") {
      const seconds = timeoutSeconds.trim() === "" ? undefined : Number(timeoutSeconds);
      patch.timeoutSeconds = seconds !== undefined && Number.isFinite(seconds)
        ? Math.min(7200, Math.max(1, Math.round(seconds))) : undefined;
      const bytes = maxOutputBytes.trim() === "" ? undefined : Number(maxOutputBytes);
      patch.maxOutputBytes = bytes !== undefined && Number.isFinite(bytes)
        ? Math.min(10_000_000, Math.max(256, Math.round(bytes))) : undefined;
      patch.network = dockerNetwork === "host" ? undefined : dockerNetwork;
      if (node.kind === "docker.build") {
        patch.noCache = dockerNoCache ? true : undefined;
        patch.pull = dockerPull ? true : undefined;
      } else {
        patch.workspaceAccess = dockerWorkspaceAccess === "rw" ? undefined : dockerWorkspaceAccess;
      }
      onSave(patch);
      return;
    }
    if (node.kind === "http.request") {
      patch.method = httpMethod === "GET" ? undefined : httpMethod;
      const seconds = timeoutSeconds.trim() === "" ? undefined : Number(timeoutSeconds);
      patch.timeoutSeconds = seconds !== undefined && Number.isFinite(seconds)
        ? Math.min(900, Math.max(1, Math.round(seconds))) : undefined;
      const bytes = maxOutputBytes.trim() === "" ? undefined : Number(maxOutputBytes);
      patch.maxOutputBytes = bytes !== undefined && Number.isFinite(bytes)
        ? Math.min(10_000_000, Math.max(256, Math.round(bytes))) : undefined;
      patch.failOnError = httpFailOnError ? undefined : false;
      patch.followRedirects = httpFollowRedirects ? undefined : false;
      onSave(patch);
      return;
    }
    if (node.kind === "command") {
      patch.command = command;
      patch.cwd = commandCwd.trim() === "" ? undefined : commandCwd.trim();
      const seconds = timeoutSeconds.trim() === "" ? undefined : Number(timeoutSeconds);
      patch.timeoutSeconds = seconds !== undefined && Number.isFinite(seconds) ? Math.min(3600, Math.max(1, Math.round(seconds))) : undefined;
      const bytes = maxOutputBytes.trim() === "" ? undefined : Number(maxOutputBytes);
      patch.maxOutputBytes = bytes !== undefined && Number.isFinite(bytes)
        ? Math.min(10_000_000, Math.max(256, Math.round(bytes))) : undefined;
      patch.failOnNonZero = failOnNonZero ? undefined : false;
      patch.requiresDind = requiresDind ? true : undefined;
      onSave(patch);
      return;
    }
    if (modelNode) {
      patch.providerId = providerId === "" ? undefined : providerId;
      patch.model = model === "" ? undefined : model;
      patch.prompt = prompt;
      patch.systemPrompt = systemPrompt;
      const parsed = temperature.trim() === "" ? undefined : Number(temperature);
      patch.temperature = parsed !== undefined && Number.isFinite(parsed) ? Math.min(2, Math.max(0, parsed)) : undefined;
      patch.reasoningEffort = reasoningEffort === "" ? undefined : reasoningEffort;
      const seconds = timeoutSeconds.trim() === "" ? undefined : Number(timeoutSeconds);
      patch.timeoutSeconds = seconds !== undefined && Number.isFinite(seconds)
        ? Math.min(MAX_LLM_TIMEOUT_SECONDS, Math.max(1, Math.round(seconds))) : undefined;
      if (llmOutputMode === "fields") {
        patch.outputMode = "fields";
        patch.jsonFields = jsonFields.map(cleanJsonField);
        const retries = llmRetries.trim() === "" ? undefined : Number(llmRetries);
        patch.retries = retries !== undefined && Number.isFinite(retries)
          ? Math.min(10, Math.max(0, Math.round(retries))) : undefined;
      } else {
        patch.outputMode = undefined;
        patch.jsonFields = undefined;
        patch.retries = undefined;
      }
      patch.logRawHttp = logRawHttp ? undefined : false;
      if (node.kind === "agent") {
        const steps = maxSteps.trim() === "" ? undefined : Number(maxSteps);
        patch.maxSteps = steps !== undefined && Number.isFinite(steps) ? Math.max(0, Math.round(steps)) : undefined;
        patch.maxMessages = messageLimit;
        patch.rootDirectory = rootDirectory.trim() === "" ? undefined : rootDirectory.trim();
        patch.tools = tools.length === 0 ? undefined : tools;
        patch.pipelineTools = pipelineToolIds.length === 0 ? undefined : pipelineToolIds;
        const selectedToolKeys = new Set<string>([...tools, ...pipelineToolIds.map(pipelineToolKey)]);
        const keptToolSettings: ToolSettings = {};
        for (const [kind, values] of Object.entries(toolSettings)) {
          if (selectedToolKeys.has(kind)) keptToolSettings[kind] = values;
        }
        patch.toolSettings = Object.keys(keptToolSettings).length === 0 ? undefined : keptToolSettings;
      }
      onSave(patch);
      return;
    }
    if (node.kind === "switch") {
      patch.switchCases = switchCases;
      patch.compareType = compareType === "text" ? undefined : compareType;
      onSave(patch);
      return;
    }
    if (node.kind === "branch") {
      const branchInputs = { ...cleanedInputs };
      const branchModes = { ...cleanedModes };
      delete branchInputs.input2;
      delete branchModes.input2;
      patch.inputValues = Object.keys(branchInputs).length === 0 ? undefined : branchInputs;
      patch.inputModes = Object.keys(branchModes).length === 0 ? undefined : branchModes;
      patch.condition = condition;
      patch.compareType = compareType === "text" ? undefined : compareType;
      patch.compareText = isUnaryBranch(condition) ? undefined : compareText;
      onSave(patch);
      return;
    }
    if (node.kind === "loop.while") {
      patch.condition = condition;
      patch.compareType = compareType === "text" ? undefined : compareType;
      patch.compareText = compareText;
      const limit = maxIterations.trim() === "" ? undefined : Number(maxIterations);
      patch.maxIterations = limit !== undefined && Number.isFinite(limit)
        ? Math.min(200, Math.max(1, Math.round(limit))) : undefined;
      onSave(patch);
      return;
    }
    if (node.kind === "ticket.any") {
      // Nothing ticked means the trigger stays open to everything of that kind.
      const boardChanged = boardConfigId !== (node.boardId ?? "");
      patch.events = events.length === 0 ? undefined : events;
      patch.typeIds = boardChanged || typeIds.length === 0 ? undefined : typeIds;
      patch.statusIds = boardChanged || statusIds.length === 0 ? undefined : statusIds;
      onSave(patch);
      return;
    }
    if (node.kind === "ticket.fields_changed") patch.watchField = watchField || undefined;
    if (node.kind === "combine" || node.kind === "pipeline.output") {
      patch.jsonFields = jsonFields.length === 0 ? undefined : jsonFields;
      onSave(patch);
      return;
    }
    if (node.kind === "memory") {
      patch.memoryRequirements = requirements.length === 0 ? undefined : requirements;
      onSave(patch);
      return;
    }
    if (node.kind === "tools") {
      patch.tools = tools.length === 0 ? undefined : tools;
      patch.pipelineTools = pipelineToolIds.length === 0 ? undefined : pipelineToolIds;
      const selected = new Set<string>([...tools, ...pipelineToolIds.map(pipelineToolKey)]);
      const kept: ToolSettings = {};
      for (const [kind, values] of Object.entries(toolSettings)) {
        if (selected.has(kind)) kept[kind] = values;
      }
      patch.toolSettings = Object.keys(kept).length === 0 ? undefined : kept;
      onSave(patch);
      return;
    }
    if (node.kind === "array") {
      patch.arrayFields = arrayFields.length === 0 ? undefined : arrayFields;
      onSave(patch);
      return;
    }
    if (node.kind === "trigger") {
      patch.fields = fields.length === 0 ? undefined : fields;
      onSave(patch);
      return;
    }
    onSave(patch);
  }
  const modelTabId = (key: ModelNodeTab) => `model-tab-${node.id}-${key}`;
  const modelPanelId = (key: ModelNodeTab) => `model-panel-${node.id}-${key}`;
  function onModelTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | undefined;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % MODEL_NODE_TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + MODEL_NODE_TABS.length) % MODEL_NODE_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = MODEL_NODE_TABS.length - 1;
    if (nextIndex === undefined) return;
    event.preventDefault();
    const next = MODEL_NODE_TABS[nextIndex]!;
    setModelTab(next.key);
    document.getElementById(modelTabId(next.key))?.focus();
  }
  const modelTabNeedsAttention: Record<ModelNodeTab, boolean> = {
    prompt: false,
    output: modelOutputInvalid,
    model: invalidMessageLimit,
    log: false,
  };
  const agentToolsSummary = (node.kind === "agent" || node.kind === "tools")
    ? <AgentToolsSummary
        id={`agent-tools-${node.id}`}
        selected={tools}
        selectedPipelineTools={pipelineToolIds}
        pipelineTools={pipelineTools}
        onEdit={tool => setToolPicker(tool === undefined ? {} : { tool })} />
    : null;
  return <>
  <ExpressionInputs.Provider value={inputGroups}>
  <Modal title="Node settings" onClose={onClose} width={writable ? "max-w-7xl" : "max-w-md"}
    footer={<><button className={btnSecondary} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={invalid} onClick={save}>Apply</button></>}>
    <div className={writable ? "grid items-start gap-3 xl:grid-cols-[20rem_minmax(0,1fr)_20rem]" : ""}>
      {writable && <aside className="min-w-0 self-start rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 xl:sticky xl:top-0 xl:max-h-[72vh] xl:overflow-y-auto dark:border-neutral-800 dark:bg-neutral-900/60">
        <NodeInputs groups={inputGroups} text={fieldText(activeValue)}
          onInsert={token => {
            const target = inserters.current[activeKey]
              ?? Object.values(inserters.current).find(insert => insert !== undefined);
            target?.(token);
          }} />
      </aside>}
      <div className={`min-w-0 space-y-3 ${writable ? "rounded-xl border border-slate-200 p-4 dark:border-neutral-800" : ""}`}>
        <div className="flex items-center gap-2.5 border-b border-slate-200 pb-3 dark:border-neutral-700">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200 dark:bg-neutral-800 dark:text-neutral-300 dark:ring-neutral-700">
            <Icon aria-hidden="true" className="size-4" />
          </span>
          <input aria-label="Node name" title="Edit node name" placeholder={defaultName} maxLength={100} value={label}
            className="min-w-0 flex-1 cursor-text rounded bg-transparent px-1.5 py-1 text-sm font-medium hover:bg-slate-100 focus:bg-slate-100 focus:outline-indigo-500 dark:hover:bg-neutral-800 dark:focus:bg-neutral-800"
            onChange={e => setLabel(e.target.value)} onBlur={() => setLabel(label.trim() || defaultName)}
            onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !invalid) save(); }} />
        </div>
        {isHandoff && <p className="text-sm text-slate-500 dark:text-neutral-400">{nodeCatalog[node.kind]!.hint}</p>}
        {node.kind === "loop.for" && <div className="space-y-1.5 rounded-lg border border-cyan-200 bg-cyan-50/60 px-3 py-2.5 text-xs leading-5 text-cyan-900 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-200">
          <p>Connect the <strong>Each item</strong> output to the first node that should run per item. Every node reached from that wire is the loop body and can use <code className="font-mono">$item</code>, <code className="font-mono">$index</code>, <code className="font-mono">$state</code> and <code className="font-mono">$items</code>.</p>
          <p>End the body with <strong>For each output</strong> to choose the JSON collected for each item. Connect the <strong>Items</strong> output to what runs after the loop; its <code className="font-mono">items</code> is the array of collected values.</p>
        </div>}
        {node.kind === "loop.result" && <p className="rounded-lg border border-cyan-200 bg-cyan-50/60 px-3 py-2.5 text-xs leading-5 text-cyan-900 dark:border-cyan-500/30 dark:bg-cyan-500/10 dark:text-cyan-200">
          Ends one For each iteration and collects <strong>Value</strong> as the result item. Leave Value blank to collect the previous body node’s JSON output, or use expressions such as <code className="font-mono">{"{{ $json }}"}</code> or <code className="font-mono">{"{{ $json.summary }}"}</code>.
        </p>}
        {isApprovalTrigger(node.kind) && <label className="block text-sm">Approval key filter
          <input className={`${inputCls} mt-1`} value={watchApproval} maxLength={64} placeholder="Any approval key"
            onChange={e => setWatchApproval(e.target.value.trim())} />
          <span className="mt-1 block text-xs text-slate-500 dark:text-neutral-400">Match the key on Human Approve, e.g. feature-planning.</span>
        </label>}
        {node.kind === "approval.request" && <div className="space-y-2 text-sm">
          <label className="block">Action
            <Select label="Action" className="mt-1" value={approvalMode === "revise" ? "revise" : "create"}
              options={[{ value: "create", label: "Create approval" }, { value: "revise", label: "Revise rejected item" }]}
              onChange={action => {
                if (action === "revise") setApprovalMode("revise");
                else if (approvalMode === "revise") setApprovalMode("create");
              }} />
          </label>
          {approvalMode === "revise" && <p className="text-xs text-slate-500 dark:text-neutral-400">
            Use in an Approval Rejected pipeline. The original ticket, item and version are selected automatically. Keep the original format.
          </p>}
        </div>}
        {definitions.error && <Alert variant="error">{definitions.error}</Alert>}
        {(actionPipelines.error || actionTarget.error) && <Alert variant="error">{actionPipelines.error || actionTarget.error}</Alert>}
        {callTargets.error && <Alert variant="error">{callTargets.error}</Alert>}
        {node.kind === "ticket.fields_changed" && <label className="block text-sm">Watch field
          <Select label="Watch field" className="mt-1" value={watchField} onChange={setWatchField}
            options={[{ value: "", label: "Any custom field" },
              ...(definitions.data ?? []).map(f => ({ value: f.key, label: f.label, caption: f.key }))]} /></label>}
        {addsAction && <ActionEditor resources={actionResources} draft={draftAction} change={patchAction}
          contextNames={triggerFields(actionInput).map(f => f.name).filter(name => actionContextFields.includes(name))}
          resolved={resolvedAction} params={params} entries={inputNodeOptionList()} pipelines={actionPipelines.data ?? []}
          samples={sampleTickets} currentTicket={selectedTicket?.id} render={actionControl} expressionKey={isTemplate(inputValues.key)}
          actionInputs={actionInputs}
          onActionInputChange={(name, config) => {
            if (config === undefined) inserters.current[`actionInput:${name}`] = undefined;
            setActionInputs(current => {
              const next = { ...current };
              if (config === undefined) delete next[name];
              else next[name] = config;
              return next;
            });
          }}
          renderActionInput={renderActionInput}
          unresolved={[...new Set(unresolved)]}
          target={actionControl("ticketId", "Ticket", <Select label="Ticket" value={selectedTicket?.id ?? ticketRef}
            onChange={id => setInputValue("ticketId", id || undefined)}
            options={[{ value: "", label: "Linked ticket" },
              ...sampleTickets.map(t => ({ value: t.id, label: `#${t.number}`, caption: t.title }))]} />, true)} />}
        {!addsAction && genericInputs.length > 0 && <div className="space-y-3">
          <p className="text-sm text-slate-500 dark:text-neutral-400">Inputs
            <span className="text-slate-400 dark:text-neutral-500"> — plain text or {"{{ expressions }}"}{!isHandoff && "; empty inherits the previous step's output"}</span></p>
          {node.kind === "sleep" && <p className="text-xs leading-5 text-slate-500 dark:text-neutral-400">
            Pauses the flow for the given number of seconds before continuing. The maximum is 3600 seconds; a larger or invalid value fails the run immediately, including values computed by expressions.
          </p>}
          {genericInputs.map(port => {
            if (node.kind === "approval.item" && (port === "required" || port === "allowCustomAnswer")) {
              const saved = fieldText(inputValues[port]).trim();
              const required = port === "required";
              // Preserve existing expressions until the user chooses a fixed value.
              const dynamic = isTemplate(inputValues[port]) && saved.includes("{{");
              return <Checkbox key={port} className="w-fit max-w-full" indeterminate={dynamic}
                checked={!dynamic && (required ? saved !== "false" && saved !== "no" : saved === "true" || saved === "yes")}
                onChange={checked => setInputValue(port, String(checked))}
                label={required ? "Required" : "Allow custom answer (Choice)"}
                description={dynamic ? <>Expression: <code className="break-all">{saved}</code></> : undefined} />;
            }
            const listOptions = ticketListOptions(port);
            const multiOptions = node.kind === "fields.set" && port === "fieldValue" && selectedField?.type === "multi"
              ? selectedField.options : undefined;
            if (listOptions === undefined && multiOptions === undefined) return <DynamicField key={port} label={inputLabel(port)} value={inputValues[port]}
              onChange={next => setInputValue(port, next)}
              placeholder={nodeInputPlaceholder(node, port)} library={library}
              code={port === "reviewCollection"}
              markdown={port === "description" || (node.kind === "ticket.comment" && port === "body")
                || (node.kind === "fields.set" && selectedField?.type === "markdown" && port === "fieldValue")}
              addImage={images.stage} resolve={images.resolve}
              multiline={port === "description" || (node.kind === "ticket.comment" && port === "body")
                || (node.kind === "fields.set" && selectedField?.type === "markdown" && port === "fieldValue")
                || (node.kind === "approval.request" && ["reviewCollection", "revisedValue", "suggestion"].includes(port))
                || (node.kind === "approval.item" && port === "value")
                || (node.kind === "loop.result" && port === "value")}
              expressionByDefault={node.kind !== "approval.request" || ["reviewCollection", "revisedValue"].includes(port)}
              onInsert={fn => { inserters.current[`in:${port}`] = fn; }}
              onFocusField={() => setActiveKey(`in:${port}`)} />;
            const mode = inputModes[port] ?? (isTemplate(inputValues[port]) ? "expression" : "list");
            const saved = fieldText(inputValues[port]) ?? "";
            let selected = saved;
            if (port === "ticketId") {
              const match = ticketOptions.data?.tickets.find(ticket =>
                ticket.id === saved || String(ticket.number) === saved || `#${ticket.number}` === saved);
              if (match !== undefined) selected = match.id;
            }
            const options = listOptions ?? [];
            const booleanOptions = listOptions !== undefined && listOptions.length === 2 &&
              listOptions.some(option => option.id === "true") && listOptions.some(option => option.id === "false");
            const missing = selected !== "" && !options.some(option => option.id === selected);
            const callTargetsLoading = selectsPipeline && port === "inputNode" && (actionNode
              ? !!actionTargetId && !pickedTarget && !actionTarget.error
              : callTargets.data === undefined && callTargets.error === null);
            const portLoading = (ticketOptionsLoading && (!actionNode || port === "ticketId")) || callTargetsLoading;
            const matchedTargets = selectsPipeline && port === "inputNode" ? matchedCallTargets() : [];
            const emptyLabel = port === "ticketId"
              ? actionNode ? "Linked ticket" : node.kind === "fields.definitions" ? "Any ticket" : "Choose a ticket"
              : port === "pipelineId" ? (actionNode ? "Choose an enabled pipeline" : "Choose a pipeline")
              : port === "inputNode"
                ? callTargetsLoading ? "Loading input nodes…"
                  : (fieldText(inputValues.pipelineId)?.trim() ?? "") === "" ? "Choose a pipeline first"
                  : isTemplate(inputValues.pipelineId) ? "Resolved at run time — use Text or Expression"
                  : matchedTargets.length > 1 ? "Select one pipeline to list its input nodes"
                  : inputNodeOptionList().length === 0 ? (actionNode ? "No Pipeline input nodes" : "No Pipeline input nodes — default")
                  : actionNode ? "Choose one Pipeline input" : "All Pipeline input nodes (default)"
              : port === "fieldKey" ? node.kind === "fields.get" || node.kind === "fields.definitions" ? "All fields" : "Select a field"
              : port === "format" && node.kind === "approval.item" ? "Markdown (default)"
              : port === "mode" ? "Wait for completion (default)"
              : port === "fieldValue" ? "Choose a value"
              : port === "readText" ? "No (default)" : "Don't change";
            const selectedMulti: string[] = (() => {
              try {
                const parsed: unknown = JSON.parse(saved || "[]");
                return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
              } catch { return []; }
            })();
            return <div key={port} className="space-y-1.5 text-sm">
              <div className="flex items-center gap-2">
                <span className="flex-1">{inputLabel(port)}</span>
                <div role="tablist" aria-label={`Input mode for ${inputLabel(port)}`}
                  className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-neutral-700 dark:bg-neutral-800/60">
                  {(["list", "text", "expression"] as const).map(optionMode => <button key={optionMode} type="button" role="tab"
                    aria-selected={mode === optionMode}
                    className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                      mode === optionMode
                        ? "bg-white text-indigo-700 shadow-sm ring-1 ring-indigo-200 dark:bg-neutral-900 dark:text-indigo-300 dark:ring-indigo-500/40"
                        : "text-slate-500 hover:bg-white/60 hover:text-slate-700 dark:text-neutral-400 dark:hover:bg-neutral-700/60 dark:hover:text-neutral-200"}`}
                    onClick={() => changeInputMode(port, optionMode)}>
                    {optionMode === "list" ? "List" : optionMode === "text" ? "Text" : "Expression"}</button>)}
                </div>
              </div>
              {mode === "list" && (multiOptions !== undefined ? <div role="group" aria-label={inputLabel(port)}
                className="flex flex-wrap gap-2 rounded-lg border border-slate-200 p-2.5 dark:border-neutral-700">
                {multiOptions.map(option => {
                  const checked = selectedMulti.includes(option);
                  return <Checkbox key={option} checked={checked} label={option} className="px-2.5 py-2 text-xs"
                    onChange={() => {
                      const next = multiOptions.filter(item => item === option ? !checked : selectedMulti.includes(item));
                      setInputValue(port, next.length === 0 ? undefined : JSON.stringify(next));
                    }} />;
                })}
                {multiOptions.length === 0 && <span className="text-xs text-slate-500 dark:text-neutral-400">This field has no choices yet.</span>}
              </div> : booleanOptions ? <div className="flex flex-wrap items-center gap-2">
                <Checkbox checked={selected === "true"}
                  label={selected === "true" ? "Yes" : selected === "false" ? "No" : emptyLabel}
                  onChange={checked => setInputValue(port, String(checked))} className="min-w-32 px-2.5 py-2" />
                {selected !== "" && <button type="button" className="cursor-pointer text-xs font-medium text-slate-500 hover:text-indigo-600 dark:text-neutral-400 dark:hover:text-indigo-300"
                  onClick={() => setInputValue(port, undefined)}>Clear</button>}
              </div> : <>
                <Select label={inputLabel(port)} value={selected} disabled={portLoading}
                  onChange={id => {
                    setInputValue(port, id || undefined);
                    if (selectsPipeline && port === "pipelineId") setInputValue("inputNode", undefined);
                  }}
                  options={[
                    { value: "", label: portLoading ? "Loading…" : emptyLabel },
                    ...(missing ? [{ value: selected, label: portLoading ? "Loading…" : `Saved: ${saved}` }] : []),
                    ...options.map(option => ({ value: option.id, label: option.label, caption: option.caption })),
                  ]} />
                {ticketOptions.error !== null && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{ticketOptions.error}</p>}
              </>)}
              {mode === "text" && <input className={`${inputCls} font-mono text-xs`} aria-label={inputLabel(port)}
                value={saved} onChange={e => setInputValue(port, e.target.value === "" ? undefined : e.target.value)} />}
              {mode === "expression" && <DynamicField label={inputLabel(port)} value={inputValues[port]}
                onChange={next => setInputValue(port, next)} placeholder={nodeInputPlaceholder(node, port)}
                library={library} expressionByDefault hideLabel hideModeSwitch
                onInsert={fn => { inserters.current[`in:${port}`] = fn; }}
                onFocusField={() => setActiveKey(`in:${port}`)} />}
              {node.kind === "pipeline.execute" && port === "inputNode" && <p className="text-xs leading-5 text-slate-500 dark:text-neutral-400">
                Starts only the chosen Pipeline input node in the target pipeline. Leave blank to start every Pipeline input node.
                When calling several target pipelines, use Text or Expression with a node ID or label.
              </p>}
            </div>;
          })}
        </div>}
        {node.kind === "approval.request" && approvalMode !== "revise" && <section
          aria-labelledby={`review-source-title-${node.id}`} className="space-y-3 border-t border-slate-200 pt-3 text-sm dark:border-neutral-700">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 id={`review-source-title-${node.id}`} className="font-semibold">Review items</h3>
              <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-neutral-400">
                Predefined items are configured here. Dynamic array accepts an <strong>Approval item</strong> JSON
                object, an array of items, or the results of a <strong>For each</strong> loop ending in Approval item.
              </p>
            </div>
            <div role="group" aria-label="Review items source"
              className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-neutral-700 dark:bg-neutral-800/70">
              {([
                ["create", "Predefined set", "Configure review item rows on this node"],
                ["collection", "Dynamic array", "Feed Approval item JSON through an expression"],
              ] as const).map(([mode, modeLabel, hint]) => <button key={mode} type="button"
                aria-pressed={approvalMode === mode} title={hint}
                className={`h-7 cursor-pointer rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 ${
                  approvalMode === mode
                    ? "bg-white text-indigo-700 shadow-sm ring-1 ring-indigo-200 dark:bg-neutral-900 dark:text-indigo-300 dark:ring-indigo-500/40"
                    : "text-slate-500 hover:bg-white/60 hover:text-slate-700 dark:text-neutral-400 dark:hover:bg-neutral-700/50 dark:hover:text-neutral-200"}`}
                onClick={() => setApprovalMode(mode)}>{modeLabel}</button>)}
            </div>
          </div>
          {approvalMode === "create"
            ? <ReviewItemsEditor items={reviewItems} onChange={setReviewItems}
                renderValue={(port, name, placeholder) => <DynamicField label={name} value={inputValues[port]} multiline rows={3}
                  onChange={next => setInputValue(port, next)} placeholder={placeholder} library={library} expressionByDefault
                  onInsert={fn => { inserters.current[`in:${port}`] = fn; }}
                  onFocusField={() => setActiveKey(`in:${port}`)} />} />
            : <div className="space-y-2">
                <DynamicField label="Items array" value={inputValues.reviewCollection}
                  onChange={next => setInputValue("reviewCollection", next)} multiline code rows={5} library={library}
                  placeholder={'{{ $json }} for one Approval item directly before this node, or {{ $json.items }} after a For each loop'}
                  expressionByDefault onInsert={fn => { inserters.current["in:reviewCollection"] = fn; }}
                  onFocusField={() => setActiveKey("in:reviewCollection")} />
                <p className="text-xs leading-5 text-slate-500 dark:text-neutral-400">
                  Each item needs a unique key; at least one item must be required. Formats: markdown, text, choice
                  (with options), json, image, artifact. For several Approval item nodes, collect them with an
                  <strong> Array</strong> node (fields of type JSON) and use <code className="font-mono">{"{{ $json }}"}</code>.
                </p>
              </div>}
        </section>}
        {ticketInputError && <p className="text-xs text-amber-700 dark:text-amber-400">{ticketInputError}</p>}
        {boardConfig !== null && <div className="space-y-1 text-sm">
          <label className="block">{boardConfig === "trigger" ? "Board filter" : "Board"}
            <Select label={boardConfig === "trigger" ? "Board filter" : "Board"} className="mt-1"
              value={boardConfigId} placeholder="Missing board"
              onChange={id => {
                setBoardConfigId(id);
                if (node.kind === "ticket.any") { setTypeIds([]); setStatusIds([]); }
              }}
              options={[{ value: "", label: boardConfig === "trigger" ? "Any board" : "Default board" },
                ...boards.map(board => ({ value: board.id, label: board.name }))]} />
          </label>
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            {boardConfig === "trigger"
              ? "Limit this trigger to one board, or leave Any board to listen to every board."
              : "Static board for this lookup. Wire the boardId input (for example from a ticket trigger) to choose another board per run."}
          </p>
        </div>}
        {nodeCatalog[node.kind]?.role === undefined && !nodeCatalog[node.kind]?.terminal && node.kind !== "loop.for"
          && (loops.length > 0 || loopId !== "") && <label className="block text-sm">Loop body
            <Select label="Loop body" className="mt-1" value={loopId} onChange={setLoopId} placeholder="Missing loop"
              options={[{ value: "", label: "Not inside a loop" }, ...loops.map(loop => ({ value: loop.id, label: loop.label }))]} />
            <span className="mt-1 block text-xs text-slate-500 dark:text-neutral-400">
              This node runs once per iteration of the chosen loop. Its inputs can use the loop variables
              <code className="mx-1 font-mono">$item</code>, <code className="mx-1 font-mono">$index</code>,
              <code className="mx-1 font-mono">$state</code> or <code className="mx-1 font-mono">$value</code>.</span>
          </label>}
        {node.kind === "trigger" && <div className="text-sm">
          <p className="text-slate-500 dark:text-neutral-400">Input fields <span className="text-slate-400 dark:text-neutral-500">— named values supplied to a run, exposed as outputs on this node</span></p>
          <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
            Each field appears in the Run dialog, pre-filled with its default (or empty when no default is set).
            Required fields must be filled before a run, ticket action or pipeline tool can start.
            Other pipelines can supply these fields by name through Execute pipeline.</p>
          {fields.length === 0 && <p className="mt-1.5 text-xs text-slate-500 dark:text-neutral-400">
            No fields configured yet, so runs fall back to a single <code className="font-mono">text</code> input.</p>}
          <FieldRows fields={fields} onChange={setFields} typeOptions={TRIGGER_FIELD_TYPES} withDefault withRequired
            make={name => ({ id: crypto.randomUUID(), name, type: "text" })} />
          {badField !== undefined && <p role="alert" className="mt-1.5 text-xs text-amber-700 dark:text-amber-400">
            {reservedField ? `“${reservedField.name}” is a read-only system field. Choose a different name.`
              : "Field names: letters, digits, “_” or “-”, unique per node."}</p>}
          <section aria-label="System fields" className="mt-5 border-t border-slate-200 pt-4 dark:border-neutral-800">
            <h3 className="flex items-center gap-1.5 font-medium">
              <LockIcon aria-hidden="true" className="size-3.5 text-slate-500 dark:text-neutral-400" />
              System fields
            </h3>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-neutral-400">
              Flowistry fills these outputs automatically. For runs started without a ticket action, the flag is false and both text fields are empty.
            </p>
            <dl className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-slate-50/60 px-3 dark:divide-neutral-800 dark:border-neutral-800 dark:bg-neutral-950/30">
              {PIPELINE_INPUT_SYSTEM_FIELDS.map(field => <div key={field.name} className="py-2.5">
                <dt className="flex flex-wrap items-center gap-2">
                  <code className="text-xs font-medium">{field.name}</code>
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase ring-1 ring-inset ${PORT_TYPE_STYLE[field.type].badge}`}>
                    {field.type}
                  </span>
                </dt>
                <dd className="mt-1 text-xs text-slate-500 dark:text-neutral-400">{field.description}</dd>
              </div>)}
            </dl>
          </section>
        </div>}
        {(node.kind === "combine" || node.kind === "pipeline.output") && <div className="text-sm">
          <p className="text-slate-500 dark:text-neutral-400">Fields <span className="text-slate-400 dark:text-neutral-500">— each one is a value input and a JSON key</span></p>
          {jsonFields.length === 0 && <p className="mt-1.5 text-xs text-slate-500 dark:text-neutral-400">
            {node.kind === "pipeline.output" ? "With no fields, the node returns its JSON input." : "No fields yet, so there is nothing to pack."}</p>}
          <FieldRows fields={jsonFields} onChange={setJsonFields} typeOptions={node.kind === "pipeline.output" ? DATA_FIELD_TYPES.filter(t => t !== "enum") : DATA_FIELD_TYPES}
            make={name => ({ id: crypto.randomUUID(), name, type: "text" })} />
          <p className="mt-1.5 text-xs text-slate-500 dark:text-neutral-400">
            Text stays a string; number and yes/no become real JSON values; JSON embeds a parsed object or array.</p>
          {badJsonField !== undefined && <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
            Field names: letters, digits, “_” or “-”, unique per node.</p>}
        </div>}
        {node.kind === "tools" && agentToolsSummary}
        {node.kind === "array" && <div className="text-sm">
          <p className="text-slate-500 dark:text-neutral-400">Fields <span className="text-slate-400 dark:text-neutral-500">— each one is a value input and one array item</span></p>
          {arrayFields.length === 0 && <p className="mt-1.5 text-xs text-slate-500 dark:text-neutral-400">
            No fields yet, so there is nothing to collect.</p>}
          <FieldRows fields={arrayFields} onChange={setArrayFields} typeOptions={DATA_FIELD_TYPES}
            make={name => ({ id: crypto.randomUUID(), name, type: "text" })} />
          <p className="mt-1.5 text-xs text-slate-500 dark:text-neutral-400">
            Text stays a string; number and yes/no become real JSON values; JSON embeds a parsed object or array. The order here is the array order.</p>
          {badArrayField !== undefined && <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
            Field names: letters, digits, “_” or “-”, unique per node.</p>}
        </div>}
        {general && <div className="space-y-3">
          <FilterGroup title="Events" hint="nothing ticked = every ticket event"
            options={ticketTriggers.map(event => ({ id: event, name: TICKET_EVENT_LABELS[event] }))}
            selected={events} onChange={next => setEvents(next as TicketTrigger[])} />
          <FilterGroup title="Ticket types" hint="nothing ticked = any type" loading={boardTypes.data === undefined}
            options={(boardTypes.data ?? []).map(type => ({ id: type.id, name: type.name }))}
            selected={typeIds} onChange={setTypeIds} />
          <FilterGroup title="Board columns" hint="nothing ticked = any column" loading={boardStatuses.data === undefined}
            options={(boardStatuses.data ?? []).map(status => ({ id: status.id, name: status.name }))}
            selected={statusIds} onChange={setStatusIds} />
          {(boardTypes.error ?? boardStatuses.error) !== null && (boardTypes.error ?? boardStatuses.error) !== undefined
            && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{boardTypes.error ?? boardStatuses.error}</p>}
        </div>}
        {canLockTicket && <Checkbox checked={preventManualChanges} onChange={setPreventManualChanges}
          label="Prevent manual changes"
          description={node.kind === "ticket.link_run" ? "Lock ticket edits and approval decisions from this step until the run ends."
            : node.kind === "ticket.deleted" ? "This event runs after deletion, so there is no ticket left to lock."
            : "Lock ticket edits and approval decisions while this event’s run is queued or running."} />}
        {modelNode && <>
          <div role="tablist" aria-label="Model node settings"
            className="flex flex-wrap items-center gap-0.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-neutral-700 dark:bg-neutral-800/60">
            {MODEL_NODE_TABS.map((tab, index) => {
              const selected = modelTab === tab.key;
              return <button key={tab.key} type="button" role="tab" id={modelTabId(tab.key)} aria-selected={selected}
                aria-controls={modelPanelId(tab.key)} tabIndex={selected ? 0 : -1}
                title={modelTabNeedsAttention[tab.key] ? `${tab.label} — needs attention` : undefined}
                onKeyDown={event => onModelTabKeyDown(event, index)}
                onClick={() => setModelTab(tab.key)}
                className={`inline-flex min-w-fit flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 ${
                  selected
                    ? "bg-white text-indigo-700 shadow-sm ring-1 ring-indigo-200 dark:bg-neutral-900 dark:text-indigo-300 dark:ring-indigo-500/40"
                    : "text-slate-500 hover:bg-white/60 hover:text-slate-700 dark:text-neutral-400 dark:hover:bg-neutral-700/50 dark:hover:text-neutral-200"}`}>
                {tab.label}
                {modelTabNeedsAttention[tab.key] && <span aria-hidden="true" className="size-1.5 rounded-full bg-red-500" />}
              </button>;
            })}
          </div>
          <div role="tabpanel" id={modelPanelId("prompt")} aria-labelledby={modelTabId("prompt")}
            hidden={modelTab !== "prompt"} className={modelTab === "prompt" ? "space-y-3" : "hidden"}>
            {node.kind === "agent" && agentToolsSummary}
            <DynamicField label="System prompt" value={systemPrompt} onChange={setSystemPrompt} multiline markdown
              addImage={images.stage} resolve={images.resolve}
              placeholder="You are Flowistry, a step inside a software-production pipeline. Answer concisely." library={library}
              onInsert={fn => { inserters.current.systemPrompt = fn; }} onFocusField={() => setActiveKey("systemPrompt")} />
            <DynamicField label="Prompt" value={prompt} onChange={setPrompt} multiline markdown
              addImage={images.stage} resolve={images.resolve}
              placeholder={"Write acceptance criteria for {{ $title }}."} library={library}
              onInsert={fn => { inserters.current.prompt = fn; }} onFocusField={() => setActiveKey("prompt")} />
          </div>
          <div role="tabpanel" id={modelPanelId("output")} aria-labelledby={modelTabId("output")}
            hidden={modelTab !== "output"} className={modelTab === "output" ? "" : "hidden"}>
          <section aria-labelledby={`llm-output-title-${node.id}`}
            className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-neutral-800 dark:bg-neutral-950/30">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 id={`llm-output-title-${node.id}`} className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Output</h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">Choose how the model returns its answer.</p>
              </div>
              <div role="group" aria-label="Final output mode"
                className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-neutral-700 dark:bg-neutral-800/70">
                {([
                  ["text", "Text", "Plain text — answer on the text port"],
                  ["fields", "Fields", "Structured fields — answer as JSON on the field ports and json"],
                ] as const).map(([mode, label, hint]) => <button key={mode} type="button"
                  aria-pressed={llmOutputMode === mode} title={hint}
                  className={`h-7 cursor-pointer rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 ${
                    llmOutputMode === mode
                      ? mode === "fields"
                        ? "bg-white text-indigo-700 shadow-sm ring-1 ring-indigo-200 dark:bg-neutral-900 dark:text-indigo-300 dark:ring-indigo-500/40"
                        : "bg-white text-slate-800 shadow-sm ring-1 ring-slate-200/80 dark:bg-neutral-900 dark:text-neutral-100 dark:ring-neutral-600"
                      : "text-slate-500 hover:bg-white/60 hover:text-slate-700 dark:text-neutral-400 dark:hover:bg-neutral-700/50 dark:hover:text-neutral-200"}`}
                  onClick={() => setLlmOutputMode(mode)}>{label}</button>)}
              </div>
            </div>
            {llmOutputMode === "text"
              ? <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-neutral-400">
                  Returns the model’s answer as plain text on{" "}
                  <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-neutral-800 dark:text-neutral-200">text</code>.
                  The same answer is available as{" "}
                  <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-neutral-800 dark:text-neutral-200">{'{ "text": "…" }'}</code>{" "}
                  on{" "}
                  <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-neutral-800 dark:text-neutral-200">json</code>.
                </p>
              : <div className="mt-3 space-y-3">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400">Output fields</span>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <SchemaStatusBadges count={jsonFields.length} problem={structuredProblem} strictSchema={providerStrictSchema} />
                        <button type="button" aria-haspopup="dialog" onClick={() => setSchemaOpen(true)}
                          title="Edit output fields, descriptions and nested schemas"
                          className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md bg-indigo-600 px-3 text-xs font-medium text-white shadow-sm transition-colors hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400">
                          <JsonFileIcon aria-hidden="true" className="size-3.5" />Schema editor
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-neutral-400">
                      Each field becomes an output and a JSON key.
                    </p>
                    {jsonFields.length === 0
                      ? <p role="status" className="mt-2 rounded-lg border border-dashed border-amber-300 bg-amber-50/70 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                          Add at least one output field to use Fields mode.</p>
                      : <div className="mt-2"><SchemaObjectTree fields={jsonFields} /></div>}
                    {structuredProblem !== null && <p role="status" className="mt-2 rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-2 text-xs text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300">
                      {structuredProblem}</p>}
                  </div>
                  <div className="border-t border-slate-200/60 pt-3 dark:border-neutral-800/70">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <label htmlFor={`llm-retries-${node.id}`} className="text-sm font-medium text-slate-800 dark:text-neutral-100">
                            Retries on validation failure
                          </label>
                          <span className="text-xs font-normal tabular-nums text-slate-400 dark:text-neutral-500">(0–10)</span>
                          <span className="group relative inline-flex">
                            <button type="button" aria-label="About retries on validation failure"
                              aria-describedby={`llm-retries-tip-${node.id}`}
                              className="grid size-5 cursor-help place-items-center rounded-full text-slate-400 outline-none transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-300">
                              <InfoIcon aria-hidden="true" className="size-3.5" />
                            </button>
                            <span id={`llm-retries-tip-${node.id}`} role="tooltip"
                              className="pointer-events-none invisible absolute left-0 top-full z-30 mt-2 w-80 max-w-[min(20rem,calc(100vw-3rem))] rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-normal leading-5 text-slate-600 opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:shadow-black/40">
                              {retryHelp}
                            </span>
                          </span>
                        </div>
                        <p id={`llm-retries-help-${node.id}`} className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
                          Extra attempts when structured output fails validation.
                        </p>
                      </div>
                      <input id={`llm-retries-${node.id}`} aria-describedby={`llm-retries-help-${node.id} llm-retries-tip-${node.id}`}
                        className={`${inputCls} w-full text-center font-mono tabular-nums sm:w-20`} type="number" inputMode="numeric"
                        min={0} max={10} step={1} value={llmRetries} placeholder="0"
                        onChange={e => setLlmRetries(e.target.value)} />
                    </div>
                  </div>
                </div>}
          </section>
          </div>
          <div role="tabpanel" id={modelPanelId("model")} aria-labelledby={modelTabId("model")}
            hidden={modelTab !== "model"} className={modelTab === "model" ? "space-y-3" : "hidden"}>
          <section aria-labelledby={`llm-settings-title-${node.id}`}
            className="rounded-xl border border-slate-200/80 bg-slate-50/55 p-4 dark:border-neutral-800 dark:bg-neutral-950/25">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h3 id={`llm-settings-title-${node.id}`} className="text-sm font-semibold text-slate-900 dark:text-neutral-100">
                Model settings</h3>
              <p className="text-xs text-slate-500 dark:text-neutral-400">Blank fields use instance defaults.</p>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block min-w-0">
                <span className={nodeFieldLabelCls}>Provider</span>
                <Select label="Provider" className="mt-1.5" value={providerId} disabled={llmProviders === undefined}
                  onChange={selectProvider} options={[
                    defaultProvider === undefined
                      ? { value: "", label: "Instance default" }
                      : { value: "", label: defaultProvider.name, caption: "Instance default" },
                    ...(providerId && !selectedProvider ? [{
                      value: providerId, disabled: true,
                      label: llmProviders === undefined ? "Saved preset" : "Unavailable preset",
                      caption: "Saved on this node",
                    }] : []),
                    ...providers.map(provider => ({ value: provider.id, label: provider.name })),
                  ]} />
              </label>
              <label className="block min-w-0">
                <span className={nodeFieldLabelCls}>Model</span>
                <Select label="Model" className="mt-1.5" value={model} disabled={!selectedProvider} onChange={setModel}
                  options={[
                    models[0] === undefined
                      ? { value: "", label: "Provider default" }
                      : { value: "", label: models[0], caption: "Provider default" },
                    ...(unavailableModel ? [{ value: model, label: model, caption: "Saved model — unavailable", disabled: true }] : []),
                    ...models.map(name => ({ value: name, label: name })),
                  ]} />
              </label>
            </div>
            {llmProvidersError !== null && <div className="mt-3"><Alert variant="error">{llmProvidersError}</Alert></div>}
            {llmProviders !== undefined && selectedProvider === undefined && <p className="mt-3 rounded-lg bg-amber-50/80 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
              {providers.length === 0 ? "Add a provider in Flowistry Settings → LLM." : "The saved provider is unavailable. Select another preset."}
            </p>}
            {selectedProvider !== undefined && unavailableModel && <p className="mt-3 rounded-lg bg-amber-50/80 px-3 py-2 text-xs text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
              The saved model is unavailable on this provider. Choose a configured model.
            </p>}
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="block min-w-0">
                <span className={nodeFieldLabelCls}>Temperature <span className={nodeFieldHintCls}>0–2</span></span>
                <input className={`${inputCls} mt-1.5 tabular-nums`} type="number" min={0} max={2} step={0.1} value={temperature}
                  placeholder="Provider default" onChange={e => setTemperature(e.target.value)} />
              </label>
              <label className="block min-w-0">
                <span className={nodeFieldLabelCls}>Reasoning <span className={nodeFieldHintCls}>effort</span></span>
                <Select className="mt-1.5" label="Reasoning effort" value={reasoningEffort}
                  onChange={value => setReasoningEffort(value as ReasoningEffort | "")}
                  options={[
                    { value: "", label: "Model default", caption: "Use the provider's default" },
                    ...reasoningEfforts.map(effort => ({ value: effort, label: REASONING_EFFORT_LABELS[effort] })),
                  ]} />
              </label>
              <label className="block min-w-0">
                <span className={nodeFieldLabelCls}>Timeout <span className={nodeFieldHintCls}>per model call</span></span>
                <span className="relative mt-1.5 block">
                  <input className={`${inputCls} pr-12 tabular-nums`} type="number" min={1} max={MAX_LLM_TIMEOUT_SECONDS} step={1} value={timeoutSeconds}
                    placeholder={node.kind === "agent" ? "120" : "30"} onChange={e => setTimeoutSeconds(e.target.value)} />
                  <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[11px] font-medium text-slate-400 dark:text-neutral-500">sec</span>
                </span>
              </label>
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-neutral-400">
              Reasoning selects the provider’s thinking effort; Off disables reasoning where the model supports toggling. Some reasoning models ignore Temperature.
            </p>
          </section>
          {node.kind === "agent" && <>
            <section aria-labelledby={`agent-limits-title-${node.id}`}
              className="rounded-xl border border-slate-200/80 bg-slate-50/55 p-4 dark:border-neutral-800 dark:bg-neutral-950/25">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 id={`agent-limits-title-${node.id}`} className="text-sm font-semibold text-slate-900 dark:text-neutral-100">
                  Agent limits</h3>
                <p className="text-xs text-slate-500 dark:text-neutral-400">Optional guards for this Agent.</p>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block min-w-0">
                  <span className={nodeFieldLabelCls}>Max steps <span className={nodeFieldHintCls}>0 = unlimited</span></span>
                  <span className="relative mt-1.5 block">
                    <input className={`${inputCls} pr-14 tabular-nums`} type="number" min={0} step={1} value={maxSteps}
                      placeholder="8" onChange={e => setMaxSteps(e.target.value)} />
                    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[11px] font-medium text-slate-400 dark:text-neutral-500">steps</span>
                  </span>
                </label>
                <label className="block min-w-0">
                  <span className={nodeFieldLabelCls}>Max messages <span className={nodeFieldHintCls}>default {DEFAULT_AGENT_MESSAGE_LIMIT}</span></span>
                  <span className="relative mt-1.5 block">
                    <input className={`${inputCls} pr-12 tabular-nums`} type="number" min={MIN_AGENT_MESSAGE_LIMIT} step={1} value={maxMessages}
                      placeholder={String(DEFAULT_AGENT_MESSAGE_LIMIT)} onChange={e => setMaxMessages(e.target.value)}
                      aria-invalid={invalidMessageLimit} aria-describedby={`max-messages-help-${node.id}`} />
                    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[11px] font-medium text-slate-400 dark:text-neutral-500">msgs</span>
                  </span>
                  <span id={`max-messages-help-${node.id}`} role={invalidMessageLimit ? "alert" : undefined}
                    className={invalidMessageLimit
                      ? "mt-1.5 block text-xs leading-5 text-red-600 dark:text-red-400"
                      : nodeFieldHelpCls}>
                    {invalidMessageLimit
                      ? "Enter a whole number of at least " + MIN_AGENT_MESSAGE_LIMIT + "."
                      : "Counts conversation history, including tool results."}
                  </span>
                </label>
              </div>
              <label className="mt-3 block min-w-0">
                <span className={nodeFieldLabelCls}>Root directory <span className={nodeFieldHintCls}>optional, workspace-relative</span></span>
                <input className={`${inputCls} mt-1.5 font-mono text-xs`} value={rootDirectory} maxLength={1000}
                  placeholder="e.g. repo or services/api" onChange={e => setRootDirectory(e.target.value)} />
                <span className={nodeFieldHelpCls}>
                  Limits Agent file, command and artifact paths to this workspace subfolder. Leave blank for the workspace root.
                </span>
              </label>
            </section>
          </>}
          </div>
          <div role="tabpanel" id={modelPanelId("log")} aria-labelledby={modelTabId("log")}
            hidden={modelTab !== "log"} className={modelTab === "log" ? "space-y-3" : "hidden"}>
            <section aria-labelledby={`llm-log-title-${node.id}`}
              className="rounded-xl border border-slate-200/80 bg-slate-50/55 p-4 dark:border-neutral-800 dark:bg-neutral-950/25">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 id={`llm-log-title-${node.id}`} className="text-sm font-semibold text-slate-900 dark:text-neutral-100">
                  Run logging</h3>
                <p className="text-xs text-slate-500 dark:text-neutral-400">Applies to future runs.</p>
              </div>
              <div className="mt-3">
                <Checkbox checked={logRawHttp} onChange={setLogRawHttp} label="Save Raw HTTP in run log"
                  description="Store each provider request and response, including prompts and images, for this run’s Raw HTTP tab. Turn off to avoid saving raw payloads for this node." />
              </div>
              <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-neutral-400">
                {logRawHttp
                  ? "Requests and responses are saved with the run and available in its Raw HTTP tab. Authorization headers are redacted."
                  : "Future runs will not save provider requests or responses for this node. Previously saved runs keep their Raw HTTP data."}
              </p>
            </section>
          </div>
        </>}
        {node.kind === "pipeline.fail" && <div className="space-y-3">
          <DynamicField label="Error message" value={gitMessage} onChange={setGitMessage} multiline rows={4}
            expressionByDefault placeholder="e.g. Build failed: {{ $json.stderr }}" library={library}
            onInsert={fn => { inserters.current.message = fn; }} onFocusField={() => setActiveKey("message")} />
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            Stops this run immediately and marks it <strong className="font-semibold text-rose-700 dark:text-rose-300">failed</strong> with
            the message above. Later nodes are skipped. Leave the message empty to use the step’s input or a generic error.</p>
        </div>}
        {(node.kind === "log" || node.kind === "log.value") && <>
          {node.kind === "log" && <DynamicField label="Message" value={gitMessage} onChange={setGitMessage} multiline rows={4}
            expressionByDefault placeholder="e.g. Processed {{ $json.title }}" library={library}
            onInsert={fn => { inserters.current.message = fn; }} onFocusField={() => setActiveKey("message")} />}
          <label className="block text-sm">Log level
            <Select label="Log level" className="mt-1" value={logLevel} onChange={value => setLogLevel(value as LogLevel)}
              options={logLevels.map(value => ({ value, label: LOG_LEVEL_LABELS[value] }))} /></label>
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            Writes a line (or block) to this run's log and continues the flow. Open <strong>Run logs</strong> in the
            project sidebar to read logs across runs.</p>
        </>}
        {isGit && <>
          {node.kind === "git.commit" && <DynamicField label="Commit message" value={gitMessage} onChange={setGitMessage}
            multiline rows={3} placeholder="Describe the change, e.g. Implement {{ $title }}"
            library={library} onInsert={fn => { inserters.current.message = fn; }} onFocusField={() => setActiveKey("message")} />}
          <div className="space-y-1.5 text-sm">
            <div className="flex items-center gap-2">
              <span className="flex-1">Repository <span className="text-slate-400 dark:text-neutral-500">(optional)</span></span>
              <div role="tablist" aria-label="Repository input mode"
                className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-neutral-700 dark:bg-neutral-800/60">
                {(["list", "text", "expression"] as const).map(mode => <button key={mode} type="button" role="tab"
                  aria-selected={gitRepositoryMode === mode}
                  className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                    gitRepositoryMode === mode
                      ? "bg-white text-indigo-700 shadow-sm ring-1 ring-indigo-200 dark:bg-neutral-900 dark:text-indigo-300 dark:ring-indigo-500/40"
                      : "text-slate-500 hover:bg-white/60 hover:text-slate-700 dark:text-neutral-400 dark:hover:bg-neutral-700/60 dark:hover:text-neutral-200"}`}
                  onClick={() => changeRepositoryMode(mode)}>
                  {mode === "list" ? "List" : mode === "text" ? "Text" : "Expression"}</button>)}
              </div>
            </div>
            {gitRepositoryMode === "list" && <>
              <Select label="Repository" value={selectedRepositoryId} disabled={repositoriesLoading} onChange={setGitRepository}
                placeholder={repositoriesLoading ? "Loading…" : "Not connected in this project"}
                options={[{ value: "", label: repositoriesLoading ? "Loading repositories…" : "First connected repository" },
                  ...repositories.map(repo => ({ value: repo.id, label: repo.name }))]} />
              {repositoriesError !== null && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{repositoriesError}</p>}
              {!repositoriesLoading && repositoriesError === null && repositories.length === 0 &&
                <p className="text-xs text-slate-500 dark:text-neutral-400">
                  No repositories are connected to this project yet. Connect one in Project → Repos, or use Text or Expression.</p>}
            </>}
            {gitRepositoryMode === "text" && <input className={inputCls} value={gitRepository} maxLength={200}
              aria-label="Repository" placeholder="Repository name or ID — blank uses the first connected repository"
              onChange={e => setGitRepository(e.target.value)} />}
            {gitRepositoryMode === "expression" && <DynamicField label="Repository" value={inputValues.repository}
              onChange={next => setInputValue("repository", next)} placeholder="{{ $('Node').json.repository }}"
              library={library} expressionByDefault hideLabel hideModeSwitch
              onInsert={fn => { inserters.current["in:repository"] = fn; }}
              onFocusField={() => setActiveKey("in:repository")} />}
          </div>
          {node.kind === "git.diff" && <>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">Diff mode
                <Select label="Diff mode" className="mt-1" value={gitDiffMode} onChange={value => setGitDiffMode(value as GitDiffMode)}
                  options={gitDiffModes.map(value => ({ value, label: GIT_DIFF_MODE_LABELS[value] }))} /></label>
              <label className="block text-sm">Max diff bytes
                <input className={`${inputCls} mt-1`} type="number" min={256} max={5_000_000} step={1}
                  value={maxOutputBytes} placeholder="65536" onChange={e => setMaxOutputBytes(e.target.value)} /></label>
            </div>
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              The optional <code className="font-mono">path</code> input limits the diff to one file or directory.
              Outputs include the diff text, stat summary, changed files list and whether anything changed.
            </p>
          </>}
          {gitBranchInputs.map(port => <DynamicField key={port} label={inputLabel(port)} value={inputValues[port]}
            onChange={next => setInputValue(port, next)} library={library}
            placeholder={node.kind === "git.clone" ? "Repository default branch, or e.g. feature/42" : inputPlaceholder(port) ?? ""}
            onInsert={fn => { inserters.current[`in:${port}`] = fn; }}
            onFocusField={() => setActiveKey(`in:${port}`)} />)}
          {hasGitBranch && <div className="space-y-1.5 text-sm">
            <div className="flex items-center gap-2">
              <span className="flex-1">
                {node.kind === "git.commit" ? "Branch to create or switch to" : node.kind === "git.push_upstream" ? "Upstream branch name" : "Branch to push"}
                <span className="text-slate-400 dark:text-neutral-500"> (optional)</span>
              </span>
              <div role="tablist" aria-label="Branch input mode"
                className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-neutral-700 dark:bg-neutral-800/60">
                {(["text", "expression"] as const).map(mode => <button key={mode} type="button" role="tab"
                  aria-selected={gitBranchMode === mode}
                  className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                    gitBranchMode === mode
                      ? "bg-white text-indigo-700 shadow-sm ring-1 ring-indigo-200 dark:bg-neutral-900 dark:text-indigo-300 dark:ring-indigo-500/40"
                      : "text-slate-500 hover:bg-white/60 hover:text-slate-700 dark:text-neutral-400 dark:hover:bg-neutral-700/60 dark:hover:text-neutral-200"}`}
                  onClick={() => setGitBranchMode(mode)}>
                  {mode === "text" ? "Text" : "Expression"}</button>)}
              </div>
            </div>
            {gitBranchMode === "text"
              ? <input className={inputCls} value={gitBranch} maxLength={255}
                aria-label="Branch" placeholder={node.kind === "git.commit" ? "Current branch; set to create or switch" : "Current branch name"}
                onChange={e => setGitBranch(e.target.value)} />
              : <DynamicField label="Branch" value={inputValues.branch}
                onChange={next => setInputValue("branch", next)} placeholder={node.kind === "git.commit" ? "e.g. {{ $json.branch }} or feature/{{ $json.id }}" : "e.g. {{ $json.branch }}"}
                library={library} expressionByDefault hideLabel hideModeSwitch
                onInsert={fn => { inserters.current["in:branch"] = fn; }}
                onFocusField={() => setActiveKey("in:branch")} />}
          </div>}
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            {node.kind === "git.clone"
              ? "Starts the run's work branch at the selected branch in the local cache. Leave Source branch blank for the repository default. Set Clone destination to \".\" (or leave blank) for the run home, or a subfolder like \"repo\"."
              : node.kind === "git.merge"
                ? <>Merges the source into the target in a clean workspace. Tracked targets refresh first.
                  {" "}<strong>Success</strong> checks out the merged target, ready for a separate push.
                  {" "}<strong>Conflict</strong> leaves the merge open and lists unresolved paths in <code>$json.conflictedFiles</code>.</>
              : node.kind === "git.commit"
                ? "Stages all workspace changes and commits them. When a branch is set, the workspace switches to it or creates it first."
                : node.kind === "git.diff"
                  ? "Reads the repository's diff from the workspace without modifying it."
                  : node.kind === "git.push"
                    ? "Pushes the branch to the local repository cache under this run's namespace; repository sync preserves those branches."
                    : "Pushes the current branch to the local cache and then asks the server to push that cache branch to the named upstream branch using the saved repository credential."}
          </p>
        </>}
        {node.kind === "command" && <>
          <DynamicField label="Command" value={command} onChange={setCommand} multiline code rows={6} expressionByDefault
            placeholder="pnpm test" library={library}
            onInsert={fn => { inserters.current.command = fn; }} onFocusField={() => setActiveKey("command")} />
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">Working directory <span className="text-slate-400 dark:text-neutral-500">(optional)</span>
              <input className={`${inputCls} mt-1`} value={commandCwd} maxLength={1000}
                placeholder="Repository root" onChange={e => setCommandCwd(e.target.value)} /></label>
            <label className="block text-sm">Timeout <span className="text-slate-400 dark:text-neutral-500">(seconds)</span>
              <input className={`${inputCls} mt-1`} type="number" min={1} max={3600} step={1} value={timeoutSeconds}
                placeholder="120" onChange={e => setTimeoutSeconds(e.target.value)} /></label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">Max output <span className="text-slate-400 dark:text-neutral-500">(bytes)</span>
              <input className={`${inputCls} mt-1`} type="number" min={256} max={10_000_000} step={1} value={maxOutputBytes}
                placeholder="65536" onChange={e => setMaxOutputBytes(e.target.value)} /></label>
            <div className="space-y-2 text-sm">
              <Checkbox checked={failOnNonZero} onChange={setFailOnNonZero}
                label="Fail when exit code is non-zero" description="Stop the run when the command exits with an error." className="px-2.5 py-2" />
              <Checkbox checked={requiresDind} onChange={setRequiresDind}
                label="Requires Docker-in-Docker" description="Run commands in the runner's Docker sidecar." className="px-2.5 py-2" />
            </div>
          </div>
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            Runs in the job workspace with a scrubbed environment (no tokens or provider keys). Output is clipped and
            streamed to the run log. Docker/Compose commands need a runner with an optional DinD sidecar.</p>
        </>}
        {node.kind === "http.request" && <>
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            Sends one HTTP request from the runner. URL, headers and body can be plain text or built from
            <code className="mx-1 font-mono">{"{{ expressions }}"}</code> such as upstream step values.</p>
          <div className="grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <label className="block text-sm">Method
              <Select label="Method" className="mt-1" value={httpMethod} onChange={value => setHttpMethod(value as HttpMethod)}
                options={httpMethods.map(value => ({ value, label: value }))} /></label>
            <DynamicField label="URL" value={inputValues.url}
              onChange={next => setInputValue("url", next)} placeholder="https://api.example.com/items"
              library={library} onInsert={fn => { inserters.current["in:url"] = fn; }}
              onFocusField={() => setActiveKey("in:url")} />
          </div>
          <DynamicField label="Headers (optional)" value={inputValues.headers}
            onChange={next => setInputValue("headers", next)} multiline code rows={3}
            placeholder={'{"Accept":"application/json","Authorization":"Bearer …"}\nor one Name: value per line'}
            library={library} onInsert={fn => { inserters.current["in:headers"] = fn; }}
            onFocusField={() => setActiveKey("in:headers")} />
          <p className="-mt-2 text-xs text-slate-500 dark:text-neutral-400">
            Use a JSON object or one <code className="font-mono">Name: value</code> header per line.</p>
          <DynamicField label="Body (optional)" value={inputValues.body}
            onChange={next => setInputValue("body", next)} multiline code rows={5}
            placeholder={'{"title":"{{ $json.title }}"}'}
            library={library} onInsert={fn => { inserters.current["in:body"] = fn; }}
            onFocusField={() => setActiveKey("in:body")} />
          <p className="-mt-2 text-xs text-slate-500 dark:text-neutral-400">
            Sent for methods other than GET and HEAD. Add a <code className="font-mono">Content-Type</code> header
            when sending JSON.</p>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">Timeout <span className="text-slate-400 dark:text-neutral-500">(seconds)</span>
              <input className={`${inputCls} mt-1`} type="number" min={1} max={900} step={1} value={timeoutSeconds}
                placeholder="30" onChange={e => setTimeoutSeconds(e.target.value)} /></label>
            <label className="block text-sm">Max response <span className="text-slate-400 dark:text-neutral-500">(bytes)</span>
              <input className={`${inputCls} mt-1`} type="number" min={256} max={10_000_000} step={1}
                value={maxOutputBytes} placeholder="262144" onChange={e => setMaxOutputBytes(e.target.value)} /></label>
          </div>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <Checkbox checked={httpFailOnError} onChange={setHttpFailOnError}
              label="Fail on 4xx / 5xx responses" description="Treat error HTTP statuses as a failed run." className="px-2.5 py-2" />
            <Checkbox checked={httpFollowRedirects} onChange={setHttpFollowRedirects}
              label="Follow redirects" description="Automatically follow 3xx responses." className="px-2.5 py-2" />
          </div>
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            Outputs: <code className="font-mono">body</code>, <code className="font-mono">status</code>,
            <code className="mx-1 font-mono">statusText</code>, <code className="mx-1 font-mono">ok</code>,
            <code className="mx-1 font-mono">headers</code> (JSON), <code className="mx-1 font-mono">truncated</code> and
            <code className="mx-1 font-mono">json</code>. Large bodies are clipped to the byte limit and marked truncated.
            Parse a JSON response with <code className="font-mono">{"JSON.parse($json.body)"}</code>.</p>
        </>}
        {node.kind === "docker.build" && <>
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            Builds a Docker image from a Dockerfile in the workspace using the runner's Docker-in-Docker daemon.
            Runs from the workspace root, so clone a repository first if the Dockerfile lives in the repo.</p>
          <div className="grid grid-cols-2 gap-3">
            <DynamicField label="Dockerfile path" value={inputValues.dockerfile}
              onChange={next => setInputValue("dockerfile", next)} placeholder="Dockerfile"
              library={library} onInsert={fn => { inserters.current["in:dockerfile"] = fn; }}
              onFocusField={() => setActiveKey("in:dockerfile")} />
            <DynamicField label="Build context" value={inputValues.context}
              onChange={next => setInputValue("context", next)} placeholder=". (workspace root)"
              library={library} onInsert={fn => { inserters.current["in:context"] = fn; }}
              onFocusField={() => setActiveKey("in:context")} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <DynamicField label="Image tag" value={inputValues.tag}
              onChange={next => setInputValue("tag", next)} placeholder="Auto-generated if empty"
              library={library} onInsert={fn => { inserters.current["in:tag"] = fn; }}
              onFocusField={() => setActiveKey("in:tag")} />
            <DynamicField label="Build target" value={inputValues.target}
              onChange={next => setInputValue("target", next)} placeholder="Optional stage name"
              library={library} onInsert={fn => { inserters.current["in:target"] = fn; }}
              onFocusField={() => setActiveKey("in:target")} />
          </div>
          <DynamicField label="Build arguments" value={inputValues.buildArgs}
            onChange={next => setInputValue("buildArgs", next)} multiline code rows={3}
            placeholder={'{"NODE_ENV":"production"}\nor one KEY=value per line'}
            library={library} onInsert={fn => { inserters.current["in:buildArgs"] = fn; }}
            onFocusField={() => setActiveKey("in:buildArgs")} />
          <div className="grid grid-cols-3 gap-3">
            <label className="block text-sm">Timeout <span className="text-slate-400 dark:text-neutral-500">(s)</span>
              <input className={`${inputCls} mt-1`} type="number" min={1} max={7200} step={1} value={timeoutSeconds}
                placeholder="600" onChange={e => setTimeoutSeconds(e.target.value)} /></label>
            <label className="block text-sm">Max output <span className="text-slate-400 dark:text-neutral-500">(bytes)</span>
              <input className={`${inputCls} mt-1`} type="number" min={256} max={10_000_000} step={1} value={maxOutputBytes}
                placeholder="262144" onChange={e => setMaxOutputBytes(e.target.value)} /></label>
            <label className="block text-sm">Build network
              <Select label="Build network" className="mt-1" value={dockerNetwork} onChange={value => setDockerNetwork(value as DockerNetworkMode)}
                options={dockerNetworkModes.map(value => ({ value, label: DOCKER_NETWORK_LABELS[value] }))} /></label>
          </div>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <Checkbox checked={dockerNoCache} onChange={setDockerNoCache}
              label="No cache" description="Build without reusing cached layers." className="px-2.5 py-2" />
            <Checkbox checked={dockerPull} onChange={setDockerPull}
              label="Pull newer base images" description="Fetch the latest base images before building." className="px-2.5 py-2" />
          </div>
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            Outputs: <code className="font-mono">image</code> and <code className="font-mono">imageName</code> (the built tag),
            <code className="font-mono">imageId</code>, stdout, stderr, exitCode and ok. Docker run nodes in this flow can use the tag automatically.
            Requires a runner with Docker-in-Docker enabled.</p>
        </>}
        {node.kind === "docker.run" && <>
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            Starts a fresh <code className="font-mono">docker run --rm</code> container and runs the command through
            <code className="mx-1 font-mono">/bin/sh -lc</code>. Leave the image empty to use the latest Docker build image in this run.
            Output streams to the run log.</p>
          <DynamicField label="Image" value={inputValues.image}
            onChange={next => setInputValue("image", next)} placeholder="node:22-bookworm or {{ $('Docker build').json.image }}"
            library={library} onInsert={fn => { inserters.current["in:image"] = fn; }}
            onFocusField={() => setActiveKey("in:image")} />
          {dockerBuilds.length > 0 && (() => {
            const imageExpr = (label: string) => `{{ $('${label.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}').json.image }}`;
            const chosen = dockerBuilds.find(build => fieldText(inputValues.image) === imageExpr(build.label))?.id ?? "";
            return <label className="block text-sm">Use image from Docker build
              <Select label="Use image from Docker build" className="mt-1" value={chosen}
                onChange={id => {
                  const build = dockerBuilds.find(entry => entry.id === id);
                  setInputValue("image", build === undefined ? undefined : { text: imageExpr(build.label), dynamic: true });
                }}
                options={[{ value: "", label: "Automatic — latest Docker build (or the value above)" },
                  ...dockerBuilds.map(build => ({ value: build.id, label: `${build.label} → image output` }))]} />
            </label>;
          })()}
          <DynamicField label="Command" value={inputValues.command}
            onChange={next => setInputValue("command", next)} multiline code rows={5} expressionByDefault
            placeholder="npm test" library={library}
            onInsert={fn => { inserters.current["in:command"] = fn; }}
            onFocusField={() => setActiveKey("in:command")} />
          <div className="grid grid-cols-2 gap-3">
            <DynamicField label="Working directory" value={inputValues.workdir}
              onChange={next => setInputValue("workdir", next)} placeholder="apps/api (maps to /workspace/apps/api)"
              library={library} onInsert={fn => { inserters.current["in:workdir"] = fn; }}
              onFocusField={() => setActiveKey("in:workdir")} />
            <label className="block text-sm">Network
              <Select label="Network" className="mt-1" value={dockerNetwork} onChange={value => setDockerNetwork(value as DockerNetworkMode)}
                options={dockerNetworkModes.map(value => ({ value, label: DOCKER_NETWORK_LABELS[value] }))} /></label>
          </div>
          <DynamicField label="Environment variables" value={inputValues.env}
            onChange={next => setInputValue("env", next)} multiline code rows={3}
            placeholder={'NODE_ENV=test\nCI=true'} library={library}
            onInsert={fn => { inserters.current["in:env"] = fn; }}
            onFocusField={() => setActiveKey("in:env")} />
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">Workspace mount
              <Select label="Workspace mount" className="mt-1" value={dockerWorkspaceAccess} onChange={value => setDockerWorkspaceAccess(value as DockerWorkspaceAccess)}
                options={dockerWorkspaceAccessModes.map(value => ({ value, label: DOCKER_WORKSPACE_ACCESS_LABELS[value] }))} /></label>
            <label className="block text-sm">Timeout <span className="text-slate-400 dark:text-neutral-500">(seconds)</span>
              <input className={`${inputCls} mt-1`} type="number" min={1} max={7200} step={1} value={timeoutSeconds}
                placeholder="300" onChange={e => setTimeoutSeconds(e.target.value)} /></label>
          </div>
          <label className="block text-sm">Max output <span className="text-slate-400 dark:text-neutral-500">(bytes)</span>
            <input className={`${inputCls} mt-1`} type="number" min={256} max={10_000_000} step={1} value={maxOutputBytes}
              placeholder="65536" onChange={e => setMaxOutputBytes(e.target.value)} /></label>
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            The workspace is mounted at <code className="font-mono">/workspace</code> inside the container; the image
            needs a POSIX shell at <code className="font-mono">/bin/sh</code>. Requires a runner with Docker-in-Docker enabled.</p>
        </>}
        {node.kind === "switch" && <div className="space-y-3">
          <DynamicField label="Value to check" value={inputValues.input1} expressionByDefault
            onChange={next => setInputValue("input1", next)} placeholder="{{ $json.actionKey }}"
            library={library} onInsert={fn => { inserters.current["in:input1"] = fn; }}
            onFocusField={() => setActiveKey("in:input1")} />
          <label className="block text-sm">Compare as
            <Select label="Compare as" className="mt-1" value={compareType} onChange={value => setCompareType(value as BranchCompareType)}
              options={branchCompareTypes.map(value => ({ value, label: BRANCH_COMPARE_LABELS[value] }))} />
          </label>
          <SwitchCasesEditor cases={switchCases} onChange={next => {
            if (!next.some(item => activeKey === `in:${item.id}`)) setActiveKey("in:input1");
            setSwitchCases(next);
          }} renderValue={(port, label) => <DynamicField label={label} value={inputValues[port]}
            onChange={next => setInputValue(port, next)} placeholder={BRANCH_COMPARE_PLACEHOLDER[compareType]} library={library}
            onInsert={fn => { inserters.current[`in:${port}`] = fn; }}
            onFocusField={() => setActiveKey(`in:${port}`)} />} />
          {switchError && <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">{switchError}</p>}
        </div>}
        {node.kind === "branch" && <div className="space-y-3 rounded-lg border border-slate-200 p-3.5 dark:border-neutral-700">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">If</p>
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              Match → <span className="font-medium text-emerald-700 dark:text-emerald-300">True</span>, otherwise → <span className="font-medium text-rose-700 dark:text-rose-300">False</span>
            </p>
          </div>
          <DynamicField label="Value to check" value={inputValues.input1}
            onChange={next => setInputValue("input1", next)} placeholder="{{ $json.text }}"
            library={library} onInsert={fn => { inserters.current["in:input1"] = fn; }}
            onFocusField={() => setActiveKey("in:input1")} />
          <div className={`grid gap-3 ${isUnaryBranch(condition) ? "" : "sm:grid-cols-2"}`}>
            <label className="block text-sm">Operator
              <Select label="Operator" className="mt-1" value={condition} onChange={value => setCondition(value as BranchCondition)}
                options={(branchTests.includes(condition) ? branchTests : [condition, ...branchTests]).map(value => ({ value, label: BRANCH_CONDITION_LABELS[value] }))} /></label>
            {!isUnaryBranch(condition) && <label className="block text-sm">Compare as
              <Select label="Compare as" className="mt-1" value={compareType} onChange={value => changeCompareType(value as BranchCompareType)}
                options={branchCompareTypes.map(value => ({ value, label: BRANCH_COMPARE_LABELS[value] }))} /></label>}
          </div>
          {isUnaryBranch(condition)
            ? <p className="rounded-md border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-500 dark:border-neutral-700 dark:text-neutral-400">
                This condition checks only the value above. No comparison value is needed.</p>
            : <DynamicField label="Compare with" value={compareText}
                onChange={setCompareText} placeholder={BRANCH_COMPARE_PLACEHOLDER[compareType]} library={library}
                onInsert={fn => { inserters.current.compareText = fn; }}
                onFocusField={() => setActiveKey("compareText")} />}
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            Matching values continue through <code className="font-mono text-emerald-700 dark:text-emerald-300">True</code>;
            all others continue through <code className="font-mono text-rose-700 dark:text-rose-300">False</code>.
            The checked value is passed through unchanged.</p>
        </div>}
        {node.kind === "loop.while" && <>
          <p className="text-sm text-slate-500 dark:text-neutral-400">
            Repeats while the current value passes this condition. Body nodes use <code className="mx-1 font-mono">$value</code>; the last body result becomes the next value. Outputs like <code className="mx-1 font-mono">done</code> continue after the loop.</p>
          <div className="space-y-3 rounded-lg border border-slate-200 p-3.5 dark:border-neutral-700">
            <label className="block text-sm">Condition
              <Select label="Condition" className="mt-1" value={condition} onChange={value => setCondition(value as BranchCondition)}
                options={(branchTests.includes(condition) ? branchTests : [condition, ...branchTests]).map(value => ({ value, label: BRANCH_CONDITION_LABELS[value] }))} /></label>
            {isUnaryBranch(condition)
              ? <p className="rounded-md border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-500 dark:border-neutral-700 dark:text-neutral-400">
                  This condition checks only the current value. No comparison value is needed.</p>
              : <>
                <label className="block text-sm">Compare as
                  <Select label="Compare as" className="mt-1" value={compareType} onChange={value => changeCompareType(value as BranchCompareType)}
                    options={branchCompareTypes.map(value => ({ value, label: BRANCH_COMPARE_LABELS[value] }))} /></label>
                <DynamicField label="Compare with" value={compareText}
                  onChange={setCompareText} placeholder={BRANCH_COMPARE_PLACEHOLDER[compareType]} library={library}
                  onInsert={fn => { inserters.current.compareText = fn; }}
                  onFocusField={() => setActiveKey("compareText")} />
              </>}
          </div>
          <label className="block text-sm">Max iterations
            <span className="text-slate-400 dark:text-neutral-500"> (1–200, default 25)</span>
            <input className={`${inputCls} mt-1`} type="number" min={1} max={200} step={1} value={maxIterations}
              placeholder="25" onChange={e => setMaxIterations(e.target.value)} /></label>
        </>}
      </div>
      {writable && <aside className="min-w-0 self-start rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 xl:sticky xl:top-0 xl:max-h-[72vh] xl:overflow-y-auto dark:border-neutral-800 dark:bg-neutral-900/60">
        <NodePreview fields={previewFields} scope={preview?.scope} runLabel={preview?.label} />
      </aside>}
    </div>
  </Modal>
  </ExpressionInputs.Provider>
  {schemaOpen && modelNode && <SchemaEditorModal
    nodeKindLabel={nodeCatalog[node.kind]!.label}
    nodeLabel={label.trim() || defaultName}
    fields={jsonFields}
    onChange={setJsonFields}
    problem={structuredProblem}
    strictSchema={providerStrictSchema}
    onClose={() => setSchemaOpen(false)} />}
  {toolPicker !== null && <AgentToolsModal
    initialExpandedTool={toolPicker.tool}
    selected={tools}
    selectedPipelineTools={pipelineToolIds}
    pipelineTools={pipelineTools}
    onChange={setTools}
    onPipelineToolsChange={setPipelineToolIds}
    toolSettings={toolSettings}
    onToolSettingsChange={(key, values) => setToolSettings(current => ({ ...current, [key]: values }))}
    onClose={() => setToolPicker(null)} />}
  </>;
}

interface SchemaTreeEntry { key: string; value: SchemaTreeValue; comma: boolean }
type SchemaTreeValue =
  | { kind: "object"; entries: SchemaTreeEntry[]; summary: string; summaryClassName: string; defaultOpen: boolean }
  | { kind: "scalar"; text: string; className: string };

const ITEM_TYPE_LABELS: Record<JsonFieldItem["type"], string> = {
  ...FIELD_TYPE_LABELS,
  json: "Any JSON",
  object: "Object",
};

function schemaTypeClassName(type: JsonFieldItem["type"]): string {
  return type === "object" ? "text-slate-600 dark:text-neutral-300" : PORT_TYPE_STYLE[type as PortType].label;
}

function schemaScalar(text: string, className: string): SchemaTreeValue {
  return { kind: "scalar", text, className };
}

function schemaEntries(raw: [string, SchemaTreeValue][]): SchemaTreeEntry[] {
  return raw.map(([key, value], index) => ({ key, value, comma: index < raw.length - 1 }));
}

function schemaObject(entries: SchemaTreeEntry[], summary: string, summaryClassName: string, defaultOpen = false): SchemaTreeValue {
  return { kind: "object", entries, summary, summaryClassName, defaultOpen };
}

function schemaItemSummary(item: JsonFieldItem): string {
  if (item.type === "object") return "Object";
  if (item.type === "array") return `Array of ${schemaItemSummary(item.items ?? { type: "json" })}`;
  return ITEM_TYPE_LABELS[item.type];
}

function schemaFieldEntries(fields: JsonField[]): SchemaTreeEntry[] {
  return fields.map((field, index) => ({
    key: field.name.trim() || `field ${index + 1}`,
    value: schemaFieldValue(field),
    comma: index < fields.length - 1,
  }));
}

function schemaFieldValue(field: JsonField): SchemaTreeValue {
  const type = field.type;
  if (type === "approval_items") return schemaItemValue(field);
  const summary = type === "array"
    ? `Array of ${schemaItemSummary(field.items ?? { type: "json" })}`
    : FIELD_TYPE_LABELS[type];
  const raw: [string, SchemaTreeValue][] = [
    ["type", schemaScalar(JSON.stringify(FIELD_TYPE_LABELS[type]), schemaTypeClassName(type))],
  ];
  if (type === "array") raw.push(["items", schemaItemValue(field.items ?? { type: "json" })]);
  if (type === "enum") raw.push(["options", schemaScalar(JSON.stringify(field.options ?? []), "hljs-string")]);
  const description = field.description?.trim();
  if (description) raw.push(["description", schemaScalar(JSON.stringify(description), "hljs-string")]);
  return schemaObject(schemaEntries(raw), summary, schemaTypeClassName(type));
}

function schemaItemValue(item: JsonFieldItem): SchemaTreeValue {
  const description = item.description?.trim();
  const withDescription = (raw: [string, SchemaTreeValue][]): [string, SchemaTreeValue][] => {
    if (description) raw.push(["description", schemaScalar(JSON.stringify(description), "hljs-string")]);
    return raw;
  };
  if (item.type === "approval_items") {
    const { formats, minItems, maxItems, minOptions, maxOptions, requireAll, descriptions } = approvalOutputRules(item.approval);
    const raw: [string, SchemaTreeValue][] = [
      ["type", schemaScalar(JSON.stringify(ITEM_TYPE_LABELS[item.type]), schemaTypeClassName(item.type))],
      ["formats", schemaScalar(JSON.stringify(formats), "hljs-string")],
      ["minItems", schemaScalar(String(minItems), "hljs-number")],
      ["maxItems", schemaScalar(String(maxItems), "hljs-number")],
      ["requireAll", schemaScalar(String(requireAll), "hljs-literal")],
    ];
    if (formats.includes("choice")) raw.push(
      ["minOptions", schemaScalar(String(minOptions), "hljs-number")],
      ["maxOptions", schemaScalar(String(maxOptions), "hljs-number")],
    );
    raw.push(["items", schemaObject(schemaEntries(approvalOutputProperties.map(key =>
      [key, schemaScalar(JSON.stringify(descriptions[key]), "hljs-string")])), "6 properties", "text-slate-500 dark:text-neutral-400")]);
    return schemaObject(schemaEntries(withDescription(raw)), `${schemaItemSummary(item)} (${minItems}–${maxItems})`, schemaTypeClassName(item.type));
  }
  if (item.type === "object") {
    const nested = schemaFieldEntries(item.fields ?? []);
    const summary = `${nested.length} field${nested.length === 1 ? "" : "s"}`;
    return schemaObject(schemaEntries(withDescription([
      ["type", schemaScalar(JSON.stringify(ITEM_TYPE_LABELS.object), schemaTypeClassName("object"))],
      ["fields", schemaObject(nested, summary, "text-slate-500 dark:text-neutral-400")],
    ])), schemaItemSummary(item), schemaTypeClassName("object"));
  }
  if (item.type === "array") {
    return schemaObject(schemaEntries(withDescription([
      ["type", schemaScalar(JSON.stringify(ITEM_TYPE_LABELS.array), schemaTypeClassName("array"))],
      ["items", schemaItemValue(item.items ?? { type: "json" })],
    ])), schemaItemSummary(item), schemaTypeClassName("array"));
  }
  if (item.type === "enum") {
    return schemaObject(schemaEntries(withDescription([
      ["type", schemaScalar(JSON.stringify(ITEM_TYPE_LABELS.enum), schemaTypeClassName("enum"))],
      ["options", schemaScalar(JSON.stringify(item.options ?? []), "hljs-string")],
    ])), schemaItemSummary(item), schemaTypeClassName("enum"));
  }
  return schemaScalar(JSON.stringify(ITEM_TYPE_LABELS[item.type]), schemaTypeClassName(item.type));
}

/** Compact JSON-like tree of output schema fields; every object node can be collapsed. */
function SchemaObjectTree({ fields }: { fields: JsonField[] }) {
  const root = useMemo(() => schemaObject(
    schemaFieldEntries(fields),
    `${fields.length} field${fields.length === 1 ? "" : "s"}`,
    "text-slate-500 dark:text-neutral-400",
    true,
  ), [fields]);
  return <div className="code-highlight overflow-x-auto rounded-lg bg-slate-100/70 px-2.5 py-2 font-mono text-xs leading-5 text-slate-600 dark:bg-neutral-950/50 dark:text-neutral-300">
    <SchemaTreeValueNode value={root} />
  </div>;
}

function SchemaTreeValueNode({ value, name, comma = false }: {
  value: SchemaTreeValue; name?: string | undefined; comma?: boolean | undefined;
}) {
  if (value.kind === "scalar") {
    return <div className="pl-5 whitespace-pre-wrap [overflow-wrap:anywhere]">
      {name !== undefined && <><span className="hljs-attr">{JSON.stringify(name)}</span>: </>}
      <span className={value.className}>{value.text}</span>{comma && ","}
    </div>;
  }
  return <SchemaTreeObjectNode value={value} name={name} comma={comma} />;
}

function SchemaTreeObjectNode({ value, name, comma = false }: {
  value: Extract<SchemaTreeValue, { kind: "object" }>; name?: string | undefined; comma?: boolean | undefined;
}) {
  const [expanded, setExpanded] = useState(value.defaultOpen);
  const suffix = comma ? "," : "";
  return <div>
    <button type="button" aria-expanded={expanded}
      aria-label={`${expanded ? "Collapse" : "Expand"} ${name ?? "output object"} (${value.summary})`}
      onClick={() => setExpanded(open => !open)}
      className="flex w-full cursor-pointer items-start rounded text-left hover:bg-slate-200/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-500 dark:hover:bg-neutral-800/70">
      <ChevronDownIcon className={`mt-0.5 mr-1 size-4 shrink-0 text-slate-400 transition-transform dark:text-neutral-500 ${expanded ? "" : "-rotate-90"}`} aria-hidden="true" />
      <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">
        {name !== undefined && <><span className="hljs-attr">{JSON.stringify(name)}</span>: </>}
        {"{"}{!expanded && <>
          {" "}<span className={value.summaryClassName}>{value.summary}</span>{" "}{"}"}{suffix}
        </>}
      </span>
    </button>
    {expanded && <>
      <div className="ml-2 border-l border-slate-200/80 pl-2 dark:border-neutral-800">
        {value.entries.map((entry, index) => <SchemaTreeValueNode key={`${entry.key}-${index}`}
          name={entry.key} value={entry.value} comma={entry.comma} />)}
      </div>
      <div className="pl-5">{`}`}{suffix}</div>
    </>}
  </div>;
}

/** Provider schema badge and field counter shared by the inline summary and schema editor. */
function SchemaStatusBadges({ count, problem, strictSchema }: {
  count: number; problem: string | null; strictSchema: boolean;
}) {
  return <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
    {count > 0 && problem === null && <span title={strictSchema
      ? "Sent to the provider as response_format json_schema with strict: true"
      : "Any JSON or untyped arrays use response_format json_object instead of strict JSON Schema"}
      className={strictSchema
        ? "rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
        : "rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-neutral-800 dark:text-neutral-300"}>
      {strictSchema ? "Strict JSON Schema" : "JSON mode"}
    </span>}
    <span className="text-[11px] font-medium tabular-nums text-slate-400 dark:text-neutral-500">
      {count} / {STRUCTURED_FIELD_LIMITS.topLevel}
    </span>
  </div>;
}

/** Wide editor for structured output fields, descriptions and nested array/object schemas. */
function SchemaEditorModal({
  nodeKindLabel, nodeLabel, fields, onChange, problem, strictSchema, onClose,
}: {
  nodeKindLabel: string; nodeLabel: string; fields: JsonField[];
  onChange: (fields: JsonField[]) => void; problem: string | null; strictSchema: boolean; onClose: () => void;
}) {
  const atLimit = fields.length >= STRUCTURED_FIELD_LIMITS.topLevel;
  function addField() {
    if (atLimit) return;
    let name = `field${fields.length + 1}`;
    while (fields.some(field => field.name === name)) name = `${name}x`;
    onChange([...fields, { id: crypto.randomUUID(), name, type: "text" }]);
  }
  return <Modal title="Schema editor"
    description={<>Structured output for <span className="font-medium text-slate-700 dark:text-neutral-200">
      {nodeKindLabel} “{nodeLabel}”</span>. Changes are kept when you apply the node settings.</>}
    onClose={onClose} width="max-w-3xl" stickyFooter
    footer={<button type="button" className={btnPrimary} onClick={onClose}>Done</button>}>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Output fields</h3>
          <SchemaStatusBadges count={fields.length} problem={problem} strictSchema={strictSchema} />
        </div>
        {fields.length > 0 && <button type="button" disabled={atLimit} onClick={addField}
          title={atLimit ? `Maximum ${STRUCTURED_FIELD_LIMITS.topLevel} fields` : undefined}
          className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-50 px-2.5 text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-45 dark:bg-indigo-500/10 dark:text-indigo-300 dark:hover:bg-indigo-500/15">
          <PlusIcon aria-hidden="true" className="size-3.5" />Add field
        </button>}
      </div>
      {fields.length === 0
        ? <div className="flex flex-col items-center rounded-xl bg-slate-50/80 px-4 py-10 text-center dark:bg-neutral-950/40">
            <span className="grid size-10 place-items-center rounded-xl bg-white text-slate-400 ring-1 ring-slate-200 dark:bg-neutral-900 dark:text-neutral-500 dark:ring-neutral-800">
              <JsonFileIcon aria-hidden="true" className="size-5" />
            </span>
            <p className="mt-3 text-sm font-medium text-slate-800 dark:text-neutral-100">No output fields yet</p>
            <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500 dark:text-neutral-400">
              Add a field to define a named output and its part of the JSON response.
            </p>
            <button type="button" onClick={addField}
              className="mt-4 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-indigo-600 px-3 text-xs font-medium text-white shadow-sm transition-colors hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400">
              <PlusIcon aria-hidden="true" className="size-3.5" />Add first field
            </button>
          </div>
        : <FieldRows fields={fields} onChange={onChange} typeOptions={STRUCTURED_FIELD_TYPES} withDescription showAdd={false}
            make={name => ({ id: crypto.randomUUID(), name, type: "text" })} />}
      {problem !== null && <p role="status" className="rounded-lg bg-amber-50/80 px-3 py-2 text-xs leading-5 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
        {problem}</p>}
      <p className="text-[11px] leading-5 text-slate-500 dark:text-neutral-400">
        All fields are required. Use Array for lists and Object items for nested schemas.
      </p>
    </div>
  </Modal>;
}

/** A fresh requirement of each type, used when a row's type is switched. */
function blankRequirement(type: MemoryRequirement["type"]): MemoryRequirement {
  if (type === "page") return { type: "page", key: "", required: false };
  if (type === "search") return { type: "search", query: "" };
  if (type === "recent") return { type: "recent", limit: 5 };
  return { type: "facts", keys: [], required: false };
}

/** Editable name + value-kind rows, shared by the manual input and Combine fields nodes. */
function EnumOptionsInput({ label, options, onChange, className }: {
  label: string; options: string[]; onChange: (options: string[]) => void; className?: string | undefined;
}) {
  const [text, setText] = useState(() => options.join(", "));
  const focused = useRef(false);
  function parse(raw: string): string[] {
    const out: string[] = [];
    for (const part of raw.split(",")) {
      const value = part.trim();
      if (value !== "" && !out.includes(value)) out.push(value);
    }
    return out;
  }
  useEffect(() => {
    if (!focused.current) setText(options.join(", "));
  }, [options]);
  return <input aria-label={label} className={className ?? `${inputCls} text-xs`} maxLength={2000}
    placeholder="Comma-separated choices, e.g. low, medium, high" value={text}
    onFocus={() => { focused.current = true; }}
    onBlur={() => { focused.current = false; setText(options.join(", ")); }}
    onChange={e => { setText(e.target.value); onChange(parse(e.target.value)); }} />;
}

const SCHEMA_FIELD = "w-full rounded-lg border border-slate-200 bg-white text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10 dark:border-neutral-800 dark:bg-neutral-950/50 dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:hover:border-neutral-700 dark:focus:border-indigo-500 dark:focus:ring-indigo-500/15";
const SCHEMA_CONTROL = `${SCHEMA_FIELD} h-9 px-3`;

/** Schema type selector using the shared custom Select with colored port dots. */
function SchemaSelect({ value, options, onChange, ariaLabel, title, className }: {
  value: string;
  options: readonly { value: string; label: string; disabled?: boolean | undefined }[];
  onChange: (value: string) => void;
  ariaLabel: string;
  title?: string | undefined;
  className?: string | undefined;
}) {
  return <Select value={value} label={ariaLabel} title={title} onChange={onChange} placeholder="Select type"
    className={className} buttonClassName={SCHEMA_CONTROL}
    options={options.map(option => {
      const style = option.value in PORT_TYPE_STYLE ? PORT_TYPE_STYLE[option.value as PortType] : undefined;
      return {
        ...option,
        leading: <span aria-hidden="true"
          className={`size-2 shrink-0 rounded-full border-2 ${style?.dot ?? "border-slate-400 dark:border-neutral-500"}`} />,
      };
    })} />;
}

function ApprovalSchemaEditor({ config, onChange }: {
  config: ApprovalOutput | undefined; onChange: (value: ApprovalOutput | undefined) => void;
}) {
  const { formats, minItems, requireAll, descriptions } = approvalOutputRules({ ...config, instructions: undefined });
  const defaults = approvalOutputRules();
  const validation = approvalOutputSchema.safeParse(config ?? {});
  const issues = validation.error?.issues ?? [];
  const formatLabels = { markdown: "Markdown", text: "Plain text", choice: "Multiple choice" };
  function update(patch: ApprovalOutput) {
    const next = { ...config, ...patch };
    if (patch.formats && !patch.formats.includes("choice")) {
      delete next.minOptions;
      delete next.maxOptions;
    }
    onChange(next);
  }
  function range(group: "Items" | "Options", title: string, hint: string) {
    const min = `min${group}` as const;
    const max = `max${group}` as const;
    const noun = group === "Items" ? "items" : "choices";
    const limit = group === "Items" ? approvalItemLimit : approvalOptionLimit;
    const issue = issues.find(issue => issue.path[0] === min || issue.path[0] === max);
    return <fieldset className="min-w-0 space-y-1.5">
      <legend className="font-medium">{title}</legend>
      <div className="grid grid-cols-2 gap-2">
        {([min, max] as const).map(key => <label key={key} className="block space-y-1">
          <span className="block">{key === min ? "Min" : "Max"} {noun}</span>
          <input type="number" className={`${SCHEMA_CONTROL} tabular-nums aria-invalid:border-rose-500`}
            min={group === "Options" ? 2 : key === min ? 0 : 1} max={limit} step={1}
            placeholder={String(defaults[key])} value={config?.[key] ?? ""}
            aria-invalid={issue?.path[0] === key}
            onChange={e => update({ [key]: e.target.value === "" ? undefined : e.target.valueAsNumber })} />
        </label>)}
      </div>
      {issue
        ? <p role="alert" className="leading-4 text-rose-600 dark:text-rose-400">{issue.message}</p>
        : <p className="leading-4 text-slate-500 dark:text-neutral-400">{hint}</p>}
    </fieldset>;
  }
  const guidance = config?.instructions ?? {};
  const instructionCount = Object.values(guidance).filter(text => text?.trim()).length;
  return <fieldset className="min-w-0 space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700 dark:border-neutral-800 dark:bg-neutral-950/30 dark:text-neutral-300">
    <legend className="sr-only">Human approval item settings</legend>
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">Allowed formats</span>
        {config && <button type="button" className="cursor-pointer font-medium text-indigo-600 hover:underline dark:text-indigo-300"
          onClick={() => onChange(undefined)}>Reset defaults</button>}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {modelApprovalFormats.map(format => {
          const checked = formats.includes(format);
          return <Checkbox key={format} checked={checked} disabled={checked && formats.length === 1}
            label={formatLabels[format]} className="px-2.5 py-2"
            onChange={() => update({ formats: modelApprovalFormats.filter(f => f === format ? !checked : formats.includes(f)) })} />;
        })}
      </div>
    </div>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-4 border-t border-slate-200 pt-3 dark:border-neutral-800">
      {range("Items", "Review items per response", minItems === 0
        ? "A minimum of 0 allows an empty list."
        : "Set the minimum to 0 to allow an empty list.")}
      {formats.includes("choice") && range("Options", "Choices per question", "Only applies to multiple-choice questions.")}
    </div>
    <div className="border-t border-slate-200 pt-3 dark:border-neutral-800">
      <Checkbox checked={requireAll} onChange={checked => update({ requireAll: checked })}
        label="Require approval for every item"
        description={requireAll
          ? "The reviewer must approve every item the model returns."
          : "The model can mark some items optional. Each non-empty list must have at least one required item."} />
    </div>
    <details className="group border-t border-slate-200 pt-2 dark:border-neutral-800">
      <summary className="flex min-h-7 cursor-pointer list-none items-center gap-1.5 font-medium">
        <ChevronRightIcon className="size-4 group-open:rotate-90" aria-hidden="true" />
        Edit property instructions{instructionCount > 0 && ` (${instructionCount} customized)`}
      </summary>
      <div className="mt-2 space-y-2.5">
        {approvalOutputProperties.map(key => <div key={key} className="block space-y-1">
          <span className="block leading-5"><span className="mr-2 font-mono font-medium">{key}</span>
            <span className="text-slate-500 dark:text-neutral-400">{descriptions[key]}</span>
          </span>
          <MarkdownEditor label={`Additional guidance for ${key}`} limit={1000} placeholder={`Additional guidance for ${key}`}
            body={guidance[key] ?? ""} onChange={value => {
              const instructions = { ...guidance, [key]: value };
              if (!value.trim()) delete instructions[key];
              update({ instructions });
            }} />
        </div>)}
      </div>
    </details>
  </fieldset>;
}

function FieldRows<T extends JsonField & { default?: string | undefined; required?: boolean | undefined }>({
  fields, onChange, typeOptions, make, withDefault = false, withRequired = false, withDescription = false,
  maxFields = STRUCTURED_FIELD_LIMITS.topLevel, depth = 0, showAdd = true,
}: {
  fields: T[]; onChange: (fields: T[]) => void; typeOptions: readonly PortType[];
  make: (name: string) => T;
  /** Show an optional pre-filled default value for pipeline input fields. */
  withDefault?: boolean;
  /** Show the Required checkbox for pipeline input fields. */
  withRequired?: boolean;
  withDescription?: boolean;
  showAdd?: boolean;
  maxFields?: number;
  depth?: number;
}) {
  function update(id: string, patch: Partial<Omit<JsonField, "id">> & { default?: string | undefined; required?: boolean | undefined }) {
    onChange(fields.map(field => {
      if (field.id !== id) return field;
      const next = { ...field, ...patch, type: patch.type ?? field.type } as T;
      if (next.options === undefined) delete next.options;
      if (next.default === undefined) delete next.default;
      if (next.required === undefined) delete next.required;
      if (next.description === undefined) delete next.description;
      if (next.items === undefined) delete next.items;
      if (next.type !== "approval_items" || next.approval === undefined) delete next.approval;
      return next;
    }));
  }
  function add() {
    let name = `field${fields.length + 1}`;
    while (fields.some(field => field.name === name)) name = `${name}x`;
    onChange([...fields, make(name)]);
  }
  return <>
    <ul className={withDescription ? "divide-y divide-slate-200/70 dark:divide-neutral-800/70" : "mt-2.5 space-y-2"}>
      {fields.map((field, i) => {
        const defaultLabel = `Field ${i + 1} default value`;
        const changeDefault = (value: string) => update(field.id, { default: value || undefined });
        const defaultField = withDefault && <div className={field.type === "text" || field.type === "markdown" ? "space-y-1" : "flex items-center gap-1.5"}>
          <span className="block shrink-0 text-[11px] font-medium uppercase tracking-wide text-slate-400 dark:text-neutral-500">Default</span>
          {field.type === "markdown"
            ? <MarkdownEditor label={defaultLabel} limit={8000} placeholder="Optional — empty by default"
                body={field.default ?? ""} onChange={changeDefault} />
            : field.type === "text"
              ? <textarea aria-label={defaultLabel} className={`${textareaCls} min-h-24 resize-y`} rows={3}
                  maxLength={8000} placeholder="Optional — empty by default" value={field.default ?? ""}
                  onChange={e => changeDefault(e.target.value)} />
              : <input aria-label={defaultLabel} className={inputCls} maxLength={8000} placeholder="Optional — empty by default"
                  value={field.default ?? ""} onChange={e => changeDefault(e.target.value)} />}
        </div>;
        const remove = () => onChange(fields.filter(f => f.id !== field.id));
        const removeButton = <button type="button" onClick={remove} aria-label={`Remove ${field.name || "field"}`} title="Remove field"
          className={withDescription
            ? "grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-500 dark:text-neutral-500 dark:hover:bg-red-500/10 dark:hover:text-red-400"
            : "grid size-9 shrink-0 cursor-pointer place-items-center rounded-md border border-transparent text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-500 dark:text-neutral-500 dark:hover:border-red-500/30 dark:hover:bg-red-500/10 dark:hover:text-red-400"}>
          <XIcon aria-hidden="true" className="size-3.5" /></button>;
        if (withDescription) return <li key={field.id} className={depth === 0
          ? "space-y-2.5 py-3.5 first:pt-0 last:pb-0"
          : "space-y-2 py-2.5 first:pt-0 last:pb-0"}>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label={`Field ${i + 1} name`} className={`${SCHEMA_CONTROL} min-w-[9rem] flex-1 font-mono text-[13px] font-medium`} maxLength={80} value={field.name}
              placeholder="field_name" onChange={e => update(field.id, { name: e.target.value.toLowerCase().replace(/\s+/g, "_") })} />
            <SchemaSelect value={field.type} ariaLabel={`Field ${i + 1} type`}
              title={field.type === "approval_items" ? "Returns review items. Branch on the list length before requesting approval." : undefined}
              className="w-56 max-w-full shrink-0"
              options={typeOptions.map(t => ({ value: t, label: FIELD_TYPE_LABELS[t],
                disabled: t === "array" && depth >= STRUCTURED_FIELD_LIMITS.depth && field.type !== "array" }))}
              onChange={value => {
                const type = value as PortType;
                update(field.id, {
                  type,
                  options: type === "enum" ? (field.options ?? []) : undefined,
                  items: type === "array" ? (field.items ?? { type: "text" }) : undefined,
                });
              }} />
            {removeButton}
          </div>
          {field.type === "enum" && <EnumOptionsInput className={SCHEMA_CONTROL} label={`Field ${i + 1} enum options`}
            options={field.options ?? []} onChange={options => update(field.id, { options })} />}
          <MarkdownEditor limit={2000}
            label={`Description for ${field.name || `field ${i + 1}`}`}
            placeholder={field.type === "array" ? "Describe the array contents (optional)"
              : field.type === "approval_items" ? "Describe the review items to generate (optional)"
                : "Describe what the model should return (optional)"}
            body={field.description ?? ""} onChange={description => update(field.id, { description })} />
          {field.type === "approval_items" && <ApprovalSchemaEditor config={field.approval}
            onChange={approval => update(field.id, { approval })} />}
          {field.type === "array" && <ItemSchemaEditor item={field.items ?? { type: "json" }}
            label={`Array items for ${field.name || `field ${i + 1}`}`} depth={depth + 1}
            onChange={items => update(field.id, { items })} />}
          {defaultField}
        </li>;
        return <li key={field.id} className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1">
              <input aria-label={`Field ${i + 1} name`} className={inputCls} maxLength={80} value={field.name}
                placeholder="field name" onChange={e => update(field.id, { name: e.target.value.toLowerCase().replace(/\s+/g, "_") })} />
            </span>
            <span className="w-32 shrink-0">
              <SchemaSelect ariaLabel={`Field ${i + 1} type`} value={field.type}
                onChange={value => {
                  const type = value as PortType;
                  update(field.id, {
                    type,
                    options: type === "enum" ? (field.options ?? []) : undefined,
                    items: type === "array" ? (field.items ?? { type: "text" }) : undefined,
                  });
                }} options={typeOptions.map(t => ({ value: t, label: FIELD_TYPE_LABELS[t] }))} />
            </span>
            {removeButton}
          </div>
          {field.type === "enum" && <div className="pl-0.5">
            <EnumOptionsInput label={`Field ${i + 1} enum options`} options={field.options ?? []}
              onChange={options => update(field.id, { options })} />
          </div>}
          {withRequired && <label className="flex w-fit cursor-pointer items-center gap-2 rounded-md py-0.5 text-xs font-medium text-slate-700 dark:text-neutral-200">
            <input type="checkbox" checked={field.required === true}
              onChange={e => update(field.id, { required: e.target.checked ? true : undefined })}
              className="size-4 shrink-0 cursor-pointer accent-indigo-600 dark:accent-indigo-400" />
            <span>Required</span>
            <span className="font-normal text-slate-400 dark:text-neutral-500">must be filled before launch</span>
          </label>}
          {defaultField}
        </li>;
      })}
    </ul>
    {showAdd && (withDescription
      ? <div className="mt-3">
          <button type="button" disabled={fields.length >= maxFields} onClick={add}
            title={fields.length >= maxFields ? `Maximum ${maxFields} fields` : undefined}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-45 dark:text-indigo-300 dark:hover:bg-indigo-500/10">
            <PlusIcon aria-hidden="true" className="size-3.5" />Add field</button>
        </div>
      : <button type="button" disabled={fields.length >= maxFields} onClick={add}
          title={fields.length >= maxFields ? `Maximum ${maxFields} fields` : undefined}
          className="mt-2.5 inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 bg-transparent px-3 text-xs font-medium text-slate-600 transition-colors hover:border-indigo-400 hover:bg-indigo-50/60 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-45 dark:border-neutral-700 dark:text-neutral-300 dark:hover:border-indigo-500/60 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300">
          <PlusIcon aria-hidden="true" className="size-3.5" />Add field</button>)}
  </>;
}

/** Recursive array-item schema editor: scalar type, enum, nested arrays, or object with fields. */
function ItemSchemaEditor({ item, onChange, label, depth }: {
  item: JsonFieldItem; onChange: (item: JsonFieldItem) => void; label: string; depth: number;
}) {
  const canNest = depth < STRUCTURED_FIELD_LIMITS.depth;
  const itemTypes = STRUCTURED_ITEM_TYPES.filter(type =>
    canNest || type === item.type || (type !== "object" && type !== "array"));
  const description = item.description?.trim() ? { description: item.description } : {};
  function changeType(type: StructuredItemType) {
    const next: JsonFieldItem = { type, ...description };
    if (type === "enum") next.options = item.options ?? [];
    if (type === "array") next.items = item.items ?? { type: "text" };
    if (type === "object") next.fields = item.fields?.length
      ? item.fields : [{ id: crypto.randomUUID(), name: "field1", type: "text" }];
    onChange(next);
  }
  return <div className="space-y-2.5">
    <div className="flex flex-wrap items-center gap-2">
      <span className="shrink-0 text-xs text-slate-500 dark:text-neutral-400">{depth === 1 ? "Array items" : "Nested items"}</span>
      <SchemaSelect value={item.type} ariaLabel={`${label} type`} className="w-48 max-w-full shrink-0"
        options={itemTypes.map(type => ({ value: type, label: STRUCTURED_ITEM_LABELS[type] }))}
        onChange={value => changeType(value as StructuredItemType)} />
    </div>
    {item.type === "enum" && <EnumOptionsInput className={SCHEMA_CONTROL} label={`${label} options`} options={item.options ?? []}
      onChange={options => onChange({ ...item, options })} />}
    {item.type === "approval_items" && <ApprovalSchemaEditor config={item.approval}
      onChange={approval => onChange({ ...item, approval })} />}
    {item.type === "object" && <div className="ml-1 border-l border-slate-200/80 pl-3 dark:border-neutral-800">
      <FieldRows fields={item.fields ?? []} onChange={fields => onChange({ ...item, fields })}
        typeOptions={STRUCTURED_FIELD_TYPES} make={name => ({ id: crypto.randomUUID(), name, type: "text" })}
        withDescription maxFields={STRUCTURED_FIELD_LIMITS.nested} depth={depth} />
    </div>}
    {item.type === "array" && <div className="ml-1 border-l border-slate-200/80 pl-3 dark:border-neutral-800">
      <ItemSchemaEditor item={item.items ?? { type: "json" }} label={label} depth={depth + 1}
        onChange={items => onChange({ ...item, items })} />
    </div>}
  </div>;
}

/** Checkbox list for a general trigger's filters; ticking nothing means “any of these”. */
function FilterGroup({ title, hint, options, selected, onChange, loading }: {
  title: string; hint?: string; options: { id: string; name: string }[];
  selected: string[]; onChange: (ids: string[]) => void; loading?: boolean;
}) {
  const missing = loading ? [] : selected.filter(id => !options.some(option => option.id === id));
  return <fieldset className="space-y-2">
    <legend className="text-sm">{title}{hint !== undefined && <span className="text-slate-400 dark:text-neutral-500"> — {hint}</span>}</legend>
    {loading && options.length === 0 && <p className="text-xs text-slate-500 dark:text-neutral-400">Loading…</p>}
    {options.map(option => <Checkbox key={option.id} checked={selected.includes(option.id)} className="px-2.5 py-2 text-sm"
      label={<span className="truncate">{option.name}</span>}
      onChange={() => onChange(toggleId(selected, option.id))} />)}
    {missing.map(id => <Checkbox key={id} checked className="px-2.5 py-2 text-sm"
      label="Removed from this project"
      onChange={() => onChange(toggleId(selected, id))} />)}
  </fieldset>;
}
