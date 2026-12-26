import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  acceptsFlowInput, BRANCH_CONDITION_LABELS, dynamicFieldsOf, edgeFlowPort, executionOrder, fieldText, flowOutputs,
  isBoardLookup, isTemplate, isUnaryBranch, nodeCatalog, nodeDefinitions, selectedTools, TICKET_EVENT_LABELS,
  triggerFields,
  type Board, type BoardLookupKind, type BranchCondition, type Graph, type GraphNode, type FlowistryClient,
  type LlmProviderCatalog, type NodeAccent, type NodeKind, type PipelineToolDefinition,
} from "@flowistry/core";
import { useResource } from "../useResource.js";
import ContextMenu, { type ContextMenuItem } from "./ContextMenu.js";
import NodePicker, { nodeMenu, nodeSearch } from "./NodePicker.js";
import { Select } from "./Select.js";
import Tooltip from "./Tooltip.js";
import { iconFor } from "./iconMap.js";
import { CenterIcon, ChevronDownIcon, CircleMinusIcon, CopyIcon, ErrorIcon, FlagIcon, InterruptedIcon, LogInIcon, PlusIcon, RunningIcon, SparklesIcon, SuccessIcon, TrashIcon, XIcon } from "./icons.js";

type Point = { x: number; y: number };

type Interaction =
  | { kind: "none" }
  | { kind: "pan"; startX: number; startY: number; viewStart: Point }
  | { kind: "node"; id: string; offsetX: number; offsetY: number }
  | { kind: "flow"; from: string; fromPort: string; cursor: Point };

const NODE_W = 208;
const FLOW_HANDLE_Y = 18; // flow handles sit on the node header centerline
const GRID = 24;

const ACCENT_DOT: Record<NodeAccent, string> = {
  emerald: "bg-emerald-500", violet: "bg-violet-500", cyan: "bg-cyan-500",
  indigo: "bg-indigo-500", fuchsia: "bg-fuchsia-500", amber: "bg-amber-500", rose: "bg-rose-500",
};

const ACCENT_ROLE: Record<NodeAccent, { text: string; tint: string }> = {
  emerald: { text: "text-emerald-600 dark:text-emerald-400", tint: "from-emerald-500/12 dark:from-emerald-400/10" },
  violet: { text: "text-violet-600 dark:text-violet-400", tint: "from-violet-500/12 dark:from-violet-400/10" },
  cyan: { text: "text-cyan-600 dark:text-cyan-400", tint: "from-cyan-500/12 dark:from-cyan-400/10" },
  indigo: { text: "text-indigo-600 dark:text-indigo-400", tint: "from-indigo-500/12 dark:from-indigo-400/10" },
  fuchsia: { text: "text-fuchsia-600 dark:text-fuchsia-400", tint: "from-fuchsia-500/12 dark:from-fuchsia-400/10" },
  amber: { text: "text-amber-600 dark:text-amber-400", tint: "from-amber-500/12 dark:from-amber-400/10" },
  rose: { text: "text-rose-600 dark:text-rose-400", tint: "from-rose-500/12 dark:from-rose-400/10" },
};

/** Card accents and hints come from the node catalog, never from a second hand-maintained table. */
const KIND_STYLE = Object.fromEntries(nodeDefinitions.map(definition => [definition.kind, {
  dot: ACCENT_DOT[definition.accent], role: ACCENT_ROLE[definition.accent], hint: definition.hint,
}])) as Record<NodeKind, { dot: string; role: { text: string; tint: string }; hint: string }>;

const flowInPos = (n: GraphNode): Point => ({ x: n.x, y: n.y + FLOW_HANDLE_Y });
function flowLabel(node: GraphNode, port: string) {
  if (node.kind === "switch" && port !== "default") {
    const item = node.switchCases?.find(c => c.id === port);
    return item?.label?.trim() || fieldText(node.inputValues?.[port]).trim() || "Set value";
  }
  return port === "each" ? "Each item" : port.charAt(0).toUpperCase() + port.slice(1);
}
const flowBadge = "pointer-events-none whitespace-nowrap rounded-md bg-slate-200/60 px-1.5 text-[10px] font-medium leading-4 text-slate-700 backdrop-blur-sm dark:bg-slate-700/50 dark:text-slate-300";
const flowOutPos = (n: GraphNode, port: string): Point => {
  const outputs = flowOutputs(n);
  const index = Math.max(0, outputs.indexOf(port));
  // Switch ports line up with the centers of their rows below the header.
  const first = n.kind === "switch" ? 36 + 6 + 12 : FLOW_HANDLE_Y;
  return { x: n.x + NODE_W, y: n.y + first + index * 24 };
};

/** Smooth horizontal-tangent curve between flow handles, inset so the arrow never overlaps. */
function flowPath(a: Point, b: Point): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
  const dir = dx >= 0 ? 1 : -1;
  const startX = a.x + dir * Math.min(7, length * 0.35);
  const endX = b.x - dir * Math.min(9, length * 0.45);
  const curve = Math.max(36, Math.min(220, Math.abs(dx) * 0.5 + Math.abs(dy) * 0.18));
  const c1x = a.x + dir * curve;
  const c2x = b.x - dir * curve;
  return `M ${startX} ${a.y} C ${c1x} ${a.y}, ${c2x} ${b.y}, ${endX} ${b.y}`;
}

/** Card summary of a general trigger's filters: board names once loaded, a count until then. */
function filterSummary(ids: string[] | undefined, entries: { id: string; name: string }[] | undefined, anyLabel: string): string {
  if (!ids?.length) return anyLabel;
  if (entries === undefined) return `${ids.length} selected`;
  return ids.map(id => entries.find(entry => entry.id === id)?.name ?? "removed").join(", ");
}

type MenuState = {
  x: number;
  y: number;
  target: { kind: "node"; id: string } | { kind: "canvas"; world: Point };
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** True when a node builds any of its text from a `{{ … }}` template rather than plain text. */
const usesTemplate = (node: GraphNode) =>
  dynamicFieldsOf(node).some(field => isTemplate(node[field.key]))
  || Object.values(node.inputValues ?? {}).some(isTemplate);

/** Provider and effective model names shown on LLM / Agent cards. */
function modelBadge(node: GraphNode, catalog: LlmProviderCatalog | undefined) {
  const providers = catalog?.providers ?? [];
  const provider = node.providerId !== undefined
    ? providers.find(entry => entry.id === node.providerId)
    : providers.find(entry => entry.id === catalog?.defaultProviderId);
  return {
    providerName: provider?.name ?? (node.providerId !== undefined ? "Unavailable provider" : catalog !== undefined ? "No provider" : "Provider"),
    modelName: node.model?.trim() || provider?.models[0] || (catalog !== undefined ? "Provider default" : "Model"),
  };
}

interface Props {
  graph: Graph;
  setGraph: Dispatch<SetStateAction<Graph>>;
  readOnly: boolean;
  boardApi?: ReturnType<FlowistryClient["tickets"]>;
  /** Project boards, so board lookups and trigger filters fetch the right board vocabulary. */
  boards?: Board[];
  /** Paints a finished/queued run over the graph: per-node status and used connections. */
  overlay?: RunOverlay;
  /** Receives the inspected node when the canvas or a node is clicked (run review). */
  onNodeSelect?: (id: string | null) => void;
  /** Run review: open the full recorded inputs and outputs without editing the graph. */
  onNodeInspect?: (id: string) => void;
  /** Project pipeline tools available to Agent nodes as tools. */
  pipelineTools?: readonly PipelineToolDefinition[] | undefined;
  /** Provider names and default models shown on model-node badges. */
  llmProviders?: LlmProviderCatalog | undefined;
  /** Editor mode: double-clicking a node opens its settings popup. */
  onNodeEdit?: (node: GraphNode) => void;
  /** Editor mode: double-clicking a tool tile on an Agent edits that tool's settings. */
  onToolEdit?: (nodeId: string, toolKey: string) => void;
  /** Stable key for persisting this flow's viewport center/zoom across remounts and tabs. */
  viewKey?: string | undefined;
}

export interface RunOverlay {
  nodeState: Map<string, "ok" | "skipped" | "failed" | "running" | "interrupted">;
  /** Keep the selected case visible even when its output has no wire. */
  switchRoutes?: Map<string, string>;
  /** Edge IDs whose source output actually produced a value. */
  activeEdges: Set<string>;
  /** Connections that led into the node where the run stopped. */
  failedEdges?: Set<string>;
  /** Connections feeding the node executing right now. */
  runningEdges?: Set<string>;
}

export default function PipelineCanvas({ graph, setGraph, readOnly, boardApi, boards = [], pipelineTools = [], llmProviders, overlay, onNodeSelect, onNodeInspect, onNodeEdit, onToolEdit, viewKey }: Props) {
  const needsTypes = graph.nodes.some(node => node.kind === "board.types" || (node.kind === "ticket.any" && !!node.typeIds?.length));
  const needsColumns = graph.nodes.some(node => node.kind === "board.columns" || (node.kind === "ticket.any" && !!node.statusIds?.length));
  const boardIdsKey = boards.map(board => board.id).join(",");
  const defaultBoardId = boards[0]?.id ?? "";
  const vocab = useResource(async () => {
    if (!boardApi || (!needsTypes && !needsColumns)) return undefined;
    const entries: Board[] = boards.length > 0
      ? boards
      : [{ id: "", name: "Default board", description: "", icon: "kanban", color: "indigo" }];
    return Promise.all(entries.map(async board => {
      const [types, columns] = await Promise.all([
        needsTypes ? boardApi.types(board.id || undefined) : Promise.resolve([]),
        needsColumns ? boardApi.statuses(board.id || undefined) : Promise.resolve([]),
      ]);
      return { id: board.id, types, columns };
    }));
  }, [boardApi, needsTypes, needsColumns, boardIdsKey]);

  function vocabForBoard(boardId: string | undefined) {
    if (vocab.data === undefined) return undefined;
    if (boardId !== undefined) return vocab.data.find(entry => entry.id === boardId);
    return boards.length === 0 ? vocab.data[0] : vocab.data.find(entry => entry.id === defaultBoardId);
  }

  function selectBoardEntry(id: string, _kind: BoardLookupKind, value: string) {
    setGraph(g => ({
      ...g, nodes: g.nodes.map(n => n.id === id ? { ...n, boardEntryId: value || undefined } : n),
    }));
  }
  const containerRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ x: 40, y: 40, zoom: 0.9 });
  const viewStorageKey = viewKey === undefined ? undefined : `flowistry:flow-view:${viewKey}`;
  const restoredViewKey = useRef<string | null>(null);
  const [centerSaved, setCenterSaved] = useState(false);
  const centerSavedTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(centerSavedTimer.current), []);

  /** Persists the viewport's world-space center and zoom, so editor saves/tab switches keep it. */
  function rememberView(next: { x: number; y: number; zoom: number }) {
    if (viewStorageKey === undefined) return;
    const el = containerRef.current;
    if (el === null) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const saved = {
      centerX: (rect.width / 2 - next.x) / next.zoom,
      centerY: (rect.height / 2 - next.y) / next.zoom,
      zoom: next.zoom,
    };
    try { window.localStorage.setItem(viewStorageKey, JSON.stringify(saved)); } catch { /* storage may be unavailable */ }
  }

  // Restore a saved world-space center on first mount (and adapt to the current canvas size).
  useLayoutEffect(() => {
    if (viewStorageKey === undefined || restoredViewKey.current === viewStorageKey) return;
    const el = containerRef.current;
    if (el === null) return;
    restoredViewKey.current = viewStorageKey;
    try {
      const raw = window.localStorage.getItem(viewStorageKey);
      if (raw === null) return;
      const saved = JSON.parse(raw) as { centerX?: unknown; centerY?: unknown; zoom?: unknown };
      if (typeof saved.centerX !== "number" || !Number.isFinite(saved.centerX)
        || typeof saved.centerY !== "number" || !Number.isFinite(saved.centerY)
        || typeof saved.zoom !== "number" || !Number.isFinite(saved.zoom)) return;
      const zoom = clamp(saved.zoom, 0.35, 2.5);
      const rect = el.getBoundingClientRect();
      setView({
        zoom,
        x: rect.width / 2 - saved.centerX * zoom,
        y: rect.height / 2 - saved.centerY * zoom,
      });
    } catch { /* ignore malformed storage */ }
  }, [viewStorageKey]);

  const [interaction, setInteraction] = useState<Interaction>({ kind: "none" });
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [addMenu, setAddMenu] = useState<{ x: number; y: number; world: Point; from: string; fromPort: string } | null>(null);
  const [pendingLink, setPendingLink] = useState<{ from: string; fromPort: string } | null>(null);
  const [picker, setPicker] = useState<{ world: Point } | null>(null);
  /** The node whose tool picker menu is open, and where it was opened. */
  const addButton = useRef<HTMLButtonElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const pickerTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!picker) return;
    const outside = (event: PointerEvent) => {
      if (!wrapperRef.current?.contains(event.target as Node)) setPicker(null);
    };
    window.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.clearTimeout(pickerTimer.current);
    };
  }, [picker]);

  const worldPoint = (clientX: number, clientY: number): Point => {
    const rect = containerRef.current!.getBoundingClientRect();
    return { x: (clientX - rect.left - view.x) / view.zoom, y: (clientY - rect.top - view.y) / view.zoom };
  };

  /** Nearest connectable flow input within a screen-constant radius (connection snapping). */
  const findSnapTarget = (fromId: string, fromPort: string, p: Point) => {
    const radius = 36 / view.zoom;
    let best: GraphNode | undefined;
    let bestDist = radius;
    for (const node of graph.nodes) {
      if (node.id === fromId || !acceptsFlowInput(node)) continue;
      if (graph.edges.some(edge => edge.from === fromId && edge.to === node.id && edgeFlowPort(edge) === fromPort)) continue;
      const pos = flowInPos(node);
      const dist = Math.hypot(pos.x - p.x, pos.y - p.y);
      if (dist >= bestDist) continue;
      const candidate = { id: "__candidate__", from: fromId, to: node.id, ...(fromPort !== "out" ? { fromPort } : {}) };
      try { executionOrder({ ...graph, edges: [...graph.edges, candidate] }, false); }
      catch { continue; }
      bestDist = dist;
      best = node;
    }
    return best;
  };

  // Wheel zoom toward the cursor; needs a non-passive listener to preventDefault.
  useEffect(() => {
    const el = containerRef.current;
    if (el === null) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      setView((v) => {
        const zoom = clamp(v.zoom * Math.exp(-e.deltaY * 0.0015), 0.35, 2.5);
        const k = zoom / v.zoom;
        const next = { zoom, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
        rememberView(next);
        return next;
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [viewStorageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drag handling lives on window so the pointer may leave the canvas.
  useEffect(() => {
    if (interaction.kind === "none") return;

    const onMove = (e: PointerEvent) => {
      if (interaction.kind === "pan") {
        setView((v) => {
          const next = {
            ...v,
            x: interaction.viewStart.x + (e.clientX - interaction.startX),
            y: interaction.viewStart.y + (e.clientY - interaction.startY),
          };
          rememberView(next);
          return next;
        });
      } else if (interaction.kind === "node") {
        const p = worldPoint(e.clientX, e.clientY);
        setGraph((g) => ({
          ...g,
          nodes: g.nodes.map((n) =>
            n.id === interaction.id ? { ...n, x: p.x - interaction.offsetX, y: p.y - interaction.offsetY } : n,
          ),
        }));
      } else if (interaction.kind === "flow") {
        const p = worldPoint(e.clientX, e.clientY);
        setInteraction((i) => (i.kind === "flow" ? { ...i, cursor: p } : i));
      }
    };

    const onUp = (e: PointerEvent) => {
      if (interaction.kind === "flow") {
        const p = worldPoint(e.clientX, e.clientY);
        const target = findSnapTarget(interaction.from, interaction.fromPort, p);
        if (target) {
          const edge = {
            id: crypto.randomUUID(), from: interaction.from, to: target.id,
            ...(interaction.fromPort !== "out" ? { fromPort: interaction.fromPort } : {}),
          };
          setGraph(g => ({ ...g, edges: [...g.edges, edge] }));
          setPendingLink(null);
          setAddMenu(null);
        } else if (!readOnly) {
          const rect = containerRef.current?.getBoundingClientRect();
          if (rect !== undefined && e.clientX >= rect.left && e.clientX <= rect.right
            && e.clientY >= rect.top && e.clientY <= rect.bottom) {
            setPendingLink({ from: interaction.from, fromPort: interaction.fromPort });
            setMenu(null);
            setAddMenu({ x: e.clientX, y: e.clientY, world: p, from: interaction.from, fromPort: interaction.fromPort });
          }
        }
      }
      setInteraction({ kind: "none" });
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    // worldPoint closes over view; pan/zoom stay constant during a drag.
  }, [interaction]); // eslint-disable-line react-hooks/exhaustive-deps

  // Delete/Backspace removes the selected node (or selected connection).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (readOnly || picker || (e.key !== "Delete" && e.key !== "Backspace")) return;
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable) return;
      if (selected !== null) {
        setGraph((g) => ({
          ...g,
          nodes: g.nodes.filter((n) => n.id !== selected)
            .map((n) => (n.loopId === selected ? { ...n, loopId: undefined } : n)),
          edges: g.edges.filter((ed) => ed.from !== selected && ed.to !== selected),
        }));
        setSelected(null);
      } else if (selectedEdge !== null) {
        setGraph((g) => ({ ...g, edges: g.edges.filter((ed) => ed.id !== selectedEdge) }));
        setSelectedEdge(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, selectedEdge, readOnly, setGraph, picker]);

  /** `input` anchors the new node's input handle at the point, used when dropping a connection. */
  const addNode = (kind: NodeKind, point: Point, anchor: "center" | "input" = "center") => {
    const x = anchor === "input" ? point.x : point.x - NODE_W / 2;
    const y = anchor === "input" ? point.y - FLOW_HANDLE_Y : point.y - 30;
    const id = crypto.randomUUID();
    const link = pendingLink;
    const connect = link !== null && nodeCatalog[kind]!.role === undefined;
    setGraph((g) => ({
      ...g,
      nodes: [...g.nodes, {
        id, kind, label: nodeCatalog[kind]!.label, x, y,
        ...(kind === "branch" && { condition: "equals" as const }),
        ...(kind === "switch" && { switchCases: [{ id: "case_1" }, { id: "case_2" }] }),
      }],
      edges: connect
        ? [...g.edges, {
          id: crypto.randomUUID(), from: link.from, to: id,
          ...(link.fromPort !== "out" ? { fromPort: link.fromPort } : {}),
        }]
        : g.edges,
    }));
    setPendingLink(null);
    setMenu(null);
    setAddMenu(null);
    setSelected(id);
  };

  const centerWorld = (): Point => {
    const rect = containerRef.current!.getBoundingClientRect();
    return worldPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  };

  /** Hover opens the group list attached to the button; leaving closes it after a grace period. */
  const openPicker = (world: Point) => {
    window.clearTimeout(pickerTimer.current);
    setPicker({ world });
  };
  const closePicker = (refocus = false) => {
    window.clearTimeout(pickerTimer.current);
    setPicker(null);
    if (refocus) addButton.current?.focus();
  };

  const duplicateNode = (id: string) => {
    const original = graph.nodes.find((n) => n.id === id);
    if (original === undefined) return;
    const copy = { ...original, id: crypto.randomUUID(), x: original.x + 32, y: original.y + 32 };
    setGraph((g) => ({ ...g, nodes: [...g.nodes, copy] }));
    setSelected(copy.id);
  };

  const removeNode = (id: string) => {
    setGraph((g) => ({
      ...g,
      nodes: g.nodes.filter((n) => n.id !== id)
        .map((n) => (n.loopId === id ? { ...n, loopId: undefined } : n)),
      edges: g.edges.filter((ed) => ed.from !== id && ed.to !== id),
    }));
    setSelected((s) => (s === id ? null : s));
  };

  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const linkSource = interaction.kind === "flow" ? nodeById.get(interaction.from) : undefined;
  const snapTarget =
    interaction.kind === "flow" ? findSnapTarget(interaction.from, interaction.fromPort, interaction.cursor) : undefined;
  const previewSource = interaction.kind === "flow"
    ? linkSource
    : addMenu === null ? undefined : nodeById.get(addMenu.from);
  const previewPort = interaction.kind === "flow" ? interaction.fromPort : addMenu?.fromPort;
  const previewTarget = interaction.kind === "flow"
    ? (snapTarget ? flowInPos(snapTarget) : interaction.cursor)
    : addMenu?.world;
  const panning = interaction.kind === "pan";

  return (
    <div className="relative isolate flex min-h-0 flex-1 flex-col">
      {!readOnly && <div
        ref={wrapperRef}
        className="absolute right-3 top-3 z-20 w-52 sm:right-4 sm:top-4"
         onMouseEnter={() => openPicker(centerWorld())}
         onMouseLeave={() => { pickerTimer.current = window.setTimeout(() => setPicker(null), 250); }}
         onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) closePicker(); }}
      >
        <button ref={addButton} aria-haspopup="menu" aria-expanded={picker !== null}
          className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium shadow-sm hover:border-indigo-400 focus-visible:outline-indigo-500 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:border-indigo-400"
          onClick={() => openPicker(centerWorld())}
          onKeyDown={e => {
            if (e.key === "Escape") closePicker();
            // The list no longer steals focus on hover; ArrowDown enters it.
            if (e.key === "ArrowDown") {
              e.preventDefault();
              if (!picker) openPicker(centerWorld());
              requestAnimationFrame(() => wrapperRef.current?.querySelector<HTMLElement>('[role="menu"] input, [role="menu"] button')?.focus());
            }
          }}>
          <PlusIcon aria-hidden="true" className="size-4 text-indigo-500" /> Add node
          <ChevronDownIcon aria-hidden="true" className={`ml-auto size-3.5 transition-transform ${picker !== null ? "rotate-180" : ""}`} />
        </button>
        {picker !== null && <NodePicker
          onClose={() => closePicker(true)}
          onPick={kind => addNode(kind, picker.world)} />}
      </div>}
      {/* Canvas */}
      <div
        ref={containerRef}
        className={`relative flex-1 touch-none select-none overflow-hidden bg-slate-50 dark:bg-neutral-950 ${
          panning ? "cursor-grabbing" : "cursor-grab"
        }`}
        style={{
          backgroundImage: "radial-gradient(circle, var(--node-dot) 1px, transparent 1px)",
          backgroundSize: `${GRID * view.zoom}px ${GRID * view.zoom}px`,
          backgroundPosition: `${view.x}px ${view.y}px`,
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          setSelected(null);
          setSelectedEdge(null);
          setPendingLink(null);
          setAddMenu(null);
          onNodeSelect?.(null);
          setInteraction({ kind: "pan", startX: e.clientX, startY: e.clientY, viewStart: { x: view.x, y: view.y } });
        }}
        onContextMenu={(e) => {
          if (readOnly) return;
          e.preventDefault();
          setPendingLink(null);
          setAddMenu(null);
          setMenu({ x: e.clientX, y: e.clientY, target: { kind: "canvas", world: worldPoint(e.clientX, e.clientY) } });
        }}
      >
        {/* Execution flow connections */}
        <svg className="pointer-events-none absolute inset-0 h-full w-full">
          <defs>
            <marker id="flow-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#14b8a6" />
            </marker>
            <marker id="flow-arrow-dim" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#94a3b8" />
            </marker>
            <marker id="flow-arrow-ok" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
            </marker>
            <marker id="flow-arrow-fail" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444" />
            </marker>
            <marker id="flow-arrow-run" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
            </marker>
          </defs>
          <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`}>
            {graph.edges.map((edge) => {
              const a = nodeById.get(edge.from);
              const b = nodeById.get(edge.to);
              if (a === undefined || b === undefined) return null;
              const port = edgeFlowPort(edge);
              const pathPort = port === "out" ? (flowOutputs(a)[0] ?? "out") : port;
              const p1 = flowOutPos(a, pathPort);
              const p2 = flowInPos(b);
              const d = flowPath(p1, p2);
              const isSelected = selectedEdge === edge.id;
              const isHovered = hoveredEdge === edge.id;
              const dim = overlay !== undefined && !overlay.activeEdges.has(edge.id);
              const failed = overlay?.failedEdges?.has(edge.id) === true;
              const running = overlay?.runningEdges?.has(edge.id) === true;
              return (
                <g key={edge.id}>
                  <path
                    d={d}
                    fill="none"
                    strokeLinecap="round"
                    className={dim
                      ? "stroke-slate-300 dark:stroke-neutral-600"
                      : failed
                        ? "stroke-red-500"
                        : running
                          ? "stroke-amber-500"
                          : overlay !== undefined
                            ? "stroke-emerald-500"
                            : isSelected ? "stroke-teal-400" : "stroke-teal-500"}
                    strokeWidth={failed || running || isHovered ? 2.8 : 2}
                    markerEnd={dim
                      ? "url(#flow-arrow-dim)"
                      : failed
                        ? "url(#flow-arrow-fail)"
                        : running
                          ? "url(#flow-arrow-run)"
                          : overlay !== undefined ? "url(#flow-arrow-ok)" : "url(#flow-arrow)"}
                  />
                  {/* Repeat the port badge only on long wires, away from the source label. */}
                  {port !== "out" && Math.hypot(p2.x - p1.x, p2.y - p1.y) > 320 && (
                    <foreignObject x={(p1.x + p2.x) / 2 - 48} y={(p1.y + p2.y) / 2 - 19}
                      width={96} height={16} aria-hidden="true">
                      <div className="flex justify-center"><span className={`${flowBadge} truncate`}>{flowLabel(a, port)}</span></div>
                    </foreignObject>
                  )}
                  {/* fat invisible stroke = hover/click target */}
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    className="pointer-events-auto cursor-pointer"
                    onMouseEnter={() => setHoveredEdge(edge.id)}
                    onMouseLeave={(e) => {
                      // Keep the button alive when the pointer moves onto it.
                      const rt = e.relatedTarget;
                      if (rt instanceof Element && rt.closest(`[data-edge-del="${edge.id}"]`) !== null) return;
                      setHoveredEdge((h) => (h === edge.id ? null : h));
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelected(null);
                      setSelectedEdge(edge.id);
                    }}
                  />
                </g>
              );
            })}
            {previewSource !== undefined && previewPort !== undefined && previewTarget !== undefined && (
              <path
                d={flowPath(flowOutPos(previewSource, previewPort), previewTarget)}
                fill="none"
                stroke="#14b8a6"
                strokeWidth={2}
                strokeLinecap="round"
              />
            )}
          </g>
        </svg>

        {/* Nodes */}
        <div
          className="absolute left-0 top-0"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, transformOrigin: "0 0" }}
        >
          {graph.nodes.map((node) => {
            const isSelected = selected === node.id;
            const isSnap = snapTarget?.id === node.id;
            const style = KIND_STYLE[node.kind]!;
            const condition: BranchCondition = node.condition ?? "notBlank";
            const lookupKind = isBoardLookup(node.kind) ? node.kind : undefined;
            const lookupVocab = lookupKind === undefined ? undefined : vocabForBoard(node.boardId);
            const lookupEntries = lookupKind === "board.columns" ? lookupVocab?.columns : lookupVocab?.types;
            const hint = node.kind === "trigger" && triggerFields(node).length > 0
              ? readOnly ? "Values supplied when the run started." : "Values you provide when running, one per field. Double-click to edit them."
              : style.hint;
            const nodeStatus = overlay?.nodeState.get(node.id);
            const outputs = flowOutputs(node);
            const definition = nodeCatalog[node.kind]!;
            const isSource = definition.role !== undefined;
            const isSink = definition.terminal === true;
            const roleShape = isSource ? "rounded-l-[26px] rounded-r-lg" : isSink ? "rounded-l-lg rounded-r-[26px]" : "rounded-lg";
            const inspectable = readOnly && onNodeInspect !== undefined;
            const inspect = () => {
              setSelected(node.id);
              setSelectedEdge(null);
              onNodeInspect?.(node.id);
            };
            return (
              <div
                key={node.id}
                role={inspectable ? "button" : undefined}
                tabIndex={inspectable ? 0 : undefined}
                aria-label={inspectable ? `Inspect ${node.label} inputs and outputs` : undefined}
                aria-haspopup={inspectable ? "dialog" : undefined}
                title={inspectable ? "Double-click to inspect inputs and outputs" : undefined}
                onKeyDown={e => {
                  if (!inspectable || (e.key !== "Enter" && e.key !== " ")) return;
                  e.preventDefault();
                  inspect();
                }}
                className={`absolute w-52 border bg-white dark:bg-neutral-900 shadow-sm transition-shadow ${roleShape} ${
                  inspectable ? "cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500" : "cursor-grab active:cursor-grabbing"
                } ${
                  nodeStatus === "running"
                    ? "border-amber-500 shadow-md ring-2 ring-amber-500/30"
                    : nodeStatus === "interrupted"
                      ? "border-dashed border-orange-500 shadow-md ring-2 ring-orange-500/25"
                      : nodeStatus === "failed"
                        ? "border-red-500 shadow-md ring-2 ring-red-500/25"
                        : nodeStatus === "ok"
                          ? "border-emerald-500/70 ring-2 ring-emerald-500/15"
                          : isSnap
                            ? "border-teal-500 shadow-md ring-2 ring-teal-300/60 dark:ring-teal-400/30"
                            : isSelected
                              ? "border-indigo-400 dark:border-indigo-500/70 shadow-md ring-2 ring-indigo-100 dark:ring-indigo-500/20"
                              : "border-slate-200 dark:border-neutral-700"
                } ${nodeStatus === "skipped" ? "opacity-60" : ""} ${
                  isSelected && nodeStatus !== undefined ? "outline-2 outline-offset-2 outline-indigo-400/80" : ""}`}
                style={{ left: node.x, top: node.y }}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  setSelected(node.id);
                  setSelectedEdge(null);
                  onNodeSelect?.(node.id);
                  if (readOnly) return;
                  const p = worldPoint(e.clientX, e.clientY);
                  setInteraction({ kind: "node", id: node.id, offsetX: p.x - node.x, offsetY: p.y - node.y });
                }}
                onDoubleClick={() => {
                  if (inspectable) inspect();
                  else if (!readOnly) onNodeEdit?.(node);
                }}
                onContextMenu={(e) => {
                  if (readOnly) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setSelected(node.id);
                  setMenu({ x: e.clientX, y: e.clientY, target: { kind: "node", id: node.id } });
                }}
              >
                <div className={`flex h-9 items-center gap-2 border-b border-slate-100 px-3 dark:border-neutral-800 ${
                  isSource ? `rounded-tl-[25px] rounded-tr-lg bg-gradient-to-r ${style.role.tint}`
                    : isSink ? `rounded-tl-lg rounded-tr-[25px] bg-gradient-to-l ${style.role.tint}` : ""
                }`}>
                  {nodeStatus === "running"
                    ? <RunningIcon aria-hidden="true" className="size-3.5 shrink-0 animate-spin text-amber-500" />
                    : nodeStatus === "interrupted"
                      ? <InterruptedIcon aria-hidden="true" className="size-3.5 shrink-0 text-orange-500" />
                      : nodeStatus === "failed"
                        ? <ErrorIcon aria-hidden="true" className="size-3.5 shrink-0 text-red-500" />
                        : nodeStatus === "ok"
                          ? <SuccessIcon aria-hidden="true" className="size-3.5 shrink-0 text-emerald-500" />
                          : nodeStatus === "skipped"
                            ? <CircleMinusIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400 dark:text-neutral-500" />
                            : isSource
                              ? <LogInIcon aria-hidden="true" className={`size-3.5 shrink-0 ${style.role.text}`} />
                              : isSink
                                ? <FlagIcon aria-hidden="true" className={`size-3.5 shrink-0 ${style.role.text}`} />
                                : <span className={`h-2 w-2 shrink-0 rounded-full ${style.dot}`} />}
                  <span className="truncate text-sm font-medium text-slate-800 dark:text-neutral-200">{node.label}</span>
                  {usesTemplate(node) && <span title="Builds its text from a {{ }} expression"
                    className="shrink-0 rounded border border-indigo-200 px-1 font-mono text-[10px] leading-4 text-indigo-600 dark:border-indigo-500/40 dark:text-indigo-300">fx</span>}
                  {isSelected && !readOnly && (
                    <button
                      aria-label={`Delete ${node.label}`}
                      className="ml-auto -mr-1 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-slate-400 dark:text-neutral-500 hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-600"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => removeNode(node.id)}
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="px-3 pb-2.5 pt-1.5 text-xs text-slate-500 dark:text-neutral-400">
                  {(node.kind === "agent" || node.kind === "llm") && (() => {
                    const badge = modelBadge(node, llmProviders);
                    return <div className="mb-1.5 flex items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50/85 px-2 py-1.5 dark:border-neutral-700/70 dark:bg-neutral-800/45">
                      <SparklesIcon aria-hidden="true" className={`size-3.5 shrink-0 ${style.role.text}`} />
                      <div className="min-w-0">
                        <p title={badge.providerName} className="truncate text-[10px] font-medium leading-3 text-slate-400 dark:text-neutral-500">
                          {badge.providerName}</p>
                        <p title={badge.modelName} className="mt-0.5 truncate text-xs font-medium leading-4 text-slate-700 dark:text-neutral-200">
                          {badge.modelName}</p>
                      </div>
                    </div>;
                  })()}
                  {(node.kind === "agent" || node.kind === "tools") && (() => {
                    // An Agent (and legacy Tools nodes) own their tool lists in settings.
                    const selectedPipelineIds = new Set(node.pipelineTools ?? []);
                    const chosen = [
                      ...selectedTools(node.tools).map(tool => ({
                        key: tool.kind, label: tool.label, hint: tool.hint, icon: tool.icon,
                        editKey: tool.kind, pipeline: false,
                      })),
                      ...pipelineTools.filter(tool => selectedPipelineIds.has(tool.id)).map(tool => ({
                        key: tool.key, label: tool.label, hint: tool.description, icon: tool.icon,
                        editKey: tool.key, pipeline: true,
                      })),
                    ];
                    return <div className="relative pb-1" onPointerDown={e => { if (!readOnly) e.stopPropagation(); }}
                      onDoubleClick={e => { if (!readOnly) e.stopPropagation(); }}>
                      <div className="space-y-0.5">
                        {chosen.map(tool => {
                          const ToolIcon = iconFor(tool.icon);
                          return <div key={tool.key}
                            className="transition-colors hover:bg-slate-200/70 dark:hover:bg-neutral-700/60">
                            <Tooltip title={tool.label} description={tool.hint} className="block min-w-0">
                              <button type="button"
                                onDoubleClick={e => {
                                  if (readOnly || onToolEdit === undefined) return;
                                  e.stopPropagation();
                                  onToolEdit(node.id, tool.editKey);
                                }}
                                className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500">
                                <span className={`grid size-5 shrink-0 place-items-center rounded-md text-white ${
                                  tool.pipeline ? "bg-violet-600 dark:bg-violet-500" : "bg-indigo-600 dark:bg-indigo-500"}`}>
                                  <ToolIcon aria-hidden="true" className="size-3" />
                                </span>
                                <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-slate-700 dark:text-neutral-200">
                                  {tool.label}</span>
                              </button>
                            </Tooltip>
                          </div>;
                        })}
                        {chosen.length === 0 && <p className="px-1 py-0.5 text-[11px] italic text-slate-400 dark:text-neutral-500">
                          {readOnly ? "No tools" : "No tools selected"}</p>}
                      </div>
                    </div>;
                  })()}
                  {node.kind === "switch" ? outputs.map(port => {
                    const caption = flowLabel(node, port);
                    const active = overlay?.switchRoutes?.get(node.id) === port;
                    return <div key={port} title={caption} className={`-mx-1 flex h-6 items-center justify-end gap-2 rounded px-1 ${
                      active ? "bg-emerald-50 dark:bg-emerald-500/10" : ""}`}>
                      {port !== "default" && <code className="mr-auto text-[10px] text-violet-700 dark:text-violet-300">{port}</code>}
                      <span className={`truncate ${port === "default" ? "font-medium" : "text-slate-700 dark:text-neutral-200"}`}>
                        {caption}
                      </span>
                      {active && <SuccessIcon aria-label="Selected output" className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />}
                    </div>;
                  }) : node.kind === "branch" ? <div className="space-y-1 pb-1">
                    <p className="line-clamp-2 text-[11px] leading-4 text-slate-600 dark:text-neutral-300">
                      {(() => {
                        const comparison = fieldText(node.compareText).trim();
                        const short = comparison.length > 42 ? `${comparison.slice(0, 42)}…` : comparison;
                        return isUnaryBranch(condition)
                          ? `True when input ${BRANCH_CONDITION_LABELS[condition]}.`
                          : comparison === ""
                            ? `True when input ${BRANCH_CONDITION_LABELS[condition]} the comparison value.`
                            : `True when input ${BRANCH_CONDITION_LABELS[condition]} “${short}”.`;
                      })()}
                    </p>
                  </div> : node.kind === "ticket.any" && (node.events?.length || node.typeIds?.length || node.statusIds?.length)
                    ? <div className="space-y-0.5 pb-1">
                      <p className="text-[11px] leading-4">Events: {node.events?.length ? node.events.map(event => TICKET_EVENT_LABELS[event]).join(", ") : "Any event"}</p>
                      <p className="text-[11px] leading-4">Types: {filterSummary(node.typeIds,
                        node.boardId ? vocabForBoard(node.boardId)?.types : vocab.data?.flatMap(entry => entry.types), "Any type")}</p>
                      <p className="text-[11px] leading-4">Columns: {filterSummary(node.statusIds,
                        node.boardId ? vocabForBoard(node.boardId)?.columns : vocab.data?.flatMap(entry => entry.columns), "Any column")}</p>
                    </div>
                    : node.kind === "loop.while" ? <div className="space-y-0.5 pb-1">
                      <p className="text-[11px] leading-4">Repeats while value {BRANCH_CONDITION_LABELS[condition]}{
                        !isUnaryBranch(condition) && fieldText(node.compareText) !== "" ? ` ${fieldText(node.compareText)}` : ""}</p>
                      <p className="text-[11px] leading-4">Max {node.maxIterations ?? 25} iterations</p>
                    </div>
                    : lookupKind && boardApi ? <div
                    onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                    <label className="block">{lookupKind === "board.types" ? "Ticket type" : "Board column"}
                      <Select className="mt-1" label={lookupKind === "board.types" ? "Ticket type" : "Board column"}
                        buttonClassName="h-8 w-full cursor-pointer rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                        value={node.boardEntryId ?? ""} disabled={readOnly || lookupEntries === undefined}
                        onChange={value => selectBoardEntry(node.id, lookupKind, value)}
                        options={[
                          { value: "", label: lookupEntries !== undefined || vocab.error !== null ? "List all" : "Loading…" },
                          ...(node.boardEntryId && !lookupEntries?.some(entry => entry.id === node.boardEntryId)
                            ? [{ value: node.boardEntryId, label: lookupEntries ? "No longer available" : node.boardEntryId }] : []),
                          ...(lookupEntries?.map(entry => ({ value: entry.id, label: entry.name })) ?? []),
                        ]} />
                    </label>
                    {vocab.error !== null && <p role="alert" className="mt-1 text-red-700 dark:text-red-400">{vocab.error}</p>}
                  </div> : node.kind === "tools" ? null : <p>{hint}</p>}
                </div>
                {acceptsFlowInput(node) && (
                  <div
                    title={`Execution flow input${isSnap && interaction.kind === "flow" ? " — release to connect" : ""}`}
                    className={`absolute -left-[7px] h-3.5 w-3.5 rounded-md border-2 transition-transform ${
                      isSnap && interaction.kind === "flow"
                        ? "scale-[1.6] border-teal-500 bg-teal-500"
                        : "border-teal-600 bg-white dark:border-teal-400 dark:bg-neutral-900"
                    }`}
                    style={{ top: flowInPos(node).y - node.y - 7 }}
                  />
                )}
                {outputs.map(port => (
                  <div key={port}
                    data-port="flow-out"
                    data-node-id={node.id}
                    title={node.kind === "loop.for"
                      ? port === "each"
                        ? "Each item — connect the body to run once per input item"
                        : "Items — continue after the loop; the collected array is available as $json.items"
                      : port === "out" ? "Execution flow output — drag to the next step"
                        : `Execution flow output: ${flowLabel(node, port)} — drag to the next step for this branch`}
                    className="absolute -right-[7px] h-3.5 w-3.5 cursor-crosshair rounded-md border-2 border-teal-600 bg-white transition-transform hover:scale-150 dark:border-teal-400 dark:bg-neutral-900"
                    style={{ top: flowOutPos(node, port).y - node.y - 7 }}
                    onPointerDown={(e) => {
                      if (readOnly || e.button !== 0) return;
                      e.stopPropagation();
                      setSelected(node.id);
                      setSelectedEdge(null);
                      setInteraction({ kind: "flow", from: node.id, fromPort: port, cursor: flowOutPos(node, port) });
                    }}
                  />
                ))}
                {node.kind !== "switch" && outputs.length > 1 && outputs.map(port => (
                  <span key={`label-${port}`} style={{ top: flowOutPos(node, port).y - node.y - 11 }}
                    className={`${flowBadge} absolute left-full ml-3 -translate-y-1/2`}>{flowLabel(node, port)}</span>
                ))}
              </div>
            );
          })}
        </div>

        {/* Hovered connection's delete button, pinned at its midpoint (screen space). */}
        {!readOnly && hoveredEdge !== null &&
          (() => {
            const edge = graph.edges.find((x) => x.id === hoveredEdge);
            if (edge === undefined) return null;
            const a = nodeById.get(edge.from);
            const b = nodeById.get(edge.to);
            if (a === undefined || b === undefined) return null;
            const port = edgeFlowPort(edge);
            const p1 = flowOutPos(a, port === "out" ? (flowOutputs(a)[0] ?? "out") : port);
            const p2 = flowInPos(b);
            return (
              <button
                data-edge-del={edge.id}
                aria-label="Delete connection"
                title="Delete connection"
                className="absolute z-10 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-md transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-600 dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-300 dark:hover:border-red-500/50 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                style={{
                  left: ((p1.x + p2.x) / 2) * view.zoom + view.x,
                  top: ((p1.y + p2.y) / 2) * view.zoom + view.y,
                }}
                onMouseLeave={() => setHoveredEdge(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  setGraph((g) => ({ ...g, edges: g.edges.filter((x) => x.id !== edge.id) }));
                  setHoveredEdge(null);
                  setSelectedEdge(null);
                }}
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            );
          })()}

        <button type="button"
          title="Save the current view as this flow's center — used when opening the flow editor and run Flow again"
          className="absolute bottom-3 left-3 z-20 inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white/90 px-2.5 text-xs font-medium text-slate-600 shadow-sm backdrop-blur transition-colors hover:border-indigo-300 hover:text-indigo-700 dark:border-neutral-700 dark:bg-neutral-900/90 dark:text-neutral-300 dark:hover:border-indigo-500/50 dark:hover:text-indigo-300"
          onClick={() => {
            rememberView(view);
            setCenterSaved(true);
            window.clearTimeout(centerSavedTimer.current);
            centerSavedTimer.current = window.setTimeout(() => setCenterSaved(false), 1500);
          }}>
          <CenterIcon aria-hidden="true" className="size-3.5" />
          {centerSaved ? "Flow center saved" : "Set flow center"}
        </button>
        <span className="pointer-events-none absolute bottom-3 right-4 rounded bg-slate-50 px-1.5 font-mono text-xs tabular-nums text-slate-500 dark:bg-neutral-950 dark:text-neutral-400">
          {Math.round(view.zoom * 100)}%
        </span>
      </div>

      {menu !== null && <ContextMenu x={menu.x} y={menu.y} onClose={() => { setMenu(null); setPendingLink(null); }} items={menuItems(menu)} />}
      {addMenu !== null && <ContextMenu label="Add node" x={addMenu.x} y={addMenu.y}
        onClose={() => { setAddMenu(null); setPendingLink(null); }}
        items={nodeMenu(kind => addNode(kind, addMenu.world, "input"))}
        search={nodeSearch(kind => addNode(kind, addMenu.world, "input"))} />}
    </div>
  );

  function menuItems(state: MenuState): ContextMenuItem[] {
    const target = state.target;
    if (target.kind === "node") {
      return [
        { label: "Duplicate", icon: CopyIcon, onClick: () => duplicateNode(target.id) },
        { label: "Delete node", icon: TrashIcon, danger: true, onClick: () => removeNode(target.id) },
      ];
    }
    const anchor = pendingLink !== null ? "input" : "center";
    return [
      {
        label: "Add node",
        icon: PlusIcon,
        ...(pendingLink !== null ? { description: "Add a node and connect it to the dropped link" } : {}),
        submenu: nodeMenu(kind => addNode(kind, target.world, anchor)),
        search: nodeSearch(kind => addNode(kind, target.world, anchor)),
      },
      { label: "Clear canvas", icon: TrashIcon, danger: true, onClick: () => setGraph({ version: 1, nodes: [], edges: [] }) },
    ];
  }
}
