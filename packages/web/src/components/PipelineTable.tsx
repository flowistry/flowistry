import type { DragEvent } from "react";
import type { PipelineSummary } from "@flowistry/core";
import Link from "./Link.js";
import { CirclePauseIcon, FolderIcon, StarIcon, TrashIcon, ZapIcon } from "./icons.js";
import { formatRelative, runStatusIconCls, RUN_STATUS, runDuration } from "./ui.js";
import { StatusIcon, statusChipClass } from "./StatusIcon.js";

/**
 * Pipelines as a flat, Azure-DevOps-style table: no card, one row per pipeline,
 * pipeline state first, followed by the newest run's status.
 * `compact` drops the header and the revision column for embedding in a card.
 */
export default function PipelineTable({ items, openPath, onDelete, onMove, onFavorite, favoriteBusyId, draggable = false, onDragStart, onDragEnd, compact = false }: {
  items: PipelineSummary[];
  openPath: (id: string) => string;
  onDelete?: (item: PipelineSummary) => void;
  onMove?: (item: PipelineSummary) => void;
  onFavorite?: (item: PipelineSummary) => void;
  favoriteBusyId?: string | null;
  draggable?: boolean;
  onDragStart?: (item: PipelineSummary, event: DragEvent<HTMLTableRowElement>) => void;
  onDragEnd?: () => void;
  compact?: boolean;
}) {
  const hasActions = onDelete !== undefined || onMove !== undefined;
  return <table className="w-full text-left text-sm">
    {!compact && <thead>
      <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500 dark:border-neutral-800 dark:text-neutral-400">
        <th scope="col" className="w-28 py-2 pr-4 font-semibold">State</th>
        <th scope="col" className="w-28 py-2 pr-4 font-semibold">Run status</th>
        <th scope="col" className="py-2 pr-4 font-semibold">Name</th>
        <th scope="col" className="w-24 py-2 pr-4 font-semibold">Revision</th>
        <th scope="col" className="w-64 py-2 pr-4 font-semibold">Last run</th>
        <th scope="col" className={`${hasActions ? "w-20" : "w-10"} py-2`}><span className="sr-only">Actions</span></th>
      </tr>
    </thead>}
    <tbody className="divide-y divide-slate-100 dark:divide-neutral-800">
      {items.map(item => <Row key={item.id} item={item} openPath={openPath} onDelete={onDelete}
        onMove={onMove} onFavorite={onFavorite} favoriteBusy={favoriteBusyId === item.id}
        draggable={draggable} onDragStart={onDragStart} onDragEnd={onDragEnd} compact={compact} />)}
    </tbody>
  </table>;
}

const stateBadges = {
  enabled: { icon: ZapIcon, cls: "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/25" },
  disabled: { icon: CirclePauseIcon, cls: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-neutral-800 dark:text-neutral-300 dark:ring-neutral-700" },
};

function Row({ item, openPath, onDelete, onMove, onFavorite, favoriteBusy, draggable, onDragStart, onDragEnd, compact }: {
  item: PipelineSummary; openPath: (id: string) => string; compact: boolean;
  onDelete?: ((item: PipelineSummary) => void) | undefined;
  onMove?: ((item: PipelineSummary) => void) | undefined;
  onFavorite?: ((item: PipelineSummary) => void) | undefined;
  favoriteBusy: boolean;
  draggable: boolean;
  onDragStart?: ((item: PipelineSummary, event: DragEvent<HTMLTableRowElement>) => void) | undefined;
  onDragEnd?: (() => void) | undefined;
}) {
  const run = item.latestRun ?? null;
  const status = run === null ? undefined : RUN_STATUS[run.status];
  const took = run === null ? undefined : runDuration(run);
  const badge = stateBadges[item.state];
  const hasActions = onDelete !== undefined || onMove !== undefined;
  return <tr className={`group ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
    draggable={draggable ? true : undefined}
    title={draggable ? "Drag to a folder to move this pipeline" : undefined}
    onDragStart={draggable && onDragStart !== undefined ? event => onDragStart(item, event) : undefined}
    onDragEnd={draggable ? onDragEnd : undefined}>
    <td className="py-2.5 pr-4">
      <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${badge.cls}`}>
        <badge.icon aria-hidden="true" className="size-3.5" />{item.state}
      </span>
    </td>
    <td className="py-2.5 pr-4">
      {status === undefined
        ? <span className="text-xs text-slate-400 dark:text-neutral-500">No runs</span>
        : <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${status.cls}`}>
          <status.icon aria-hidden="true" className={`size-3.5 shrink-0 ${runStatusIconCls(status)}`} />{status.label}
        </span>}
    </td>
    <td className="py-2.5 pr-4">
      <span className="flex min-w-0 max-w-[34rem] items-center gap-1.5">
        {draggable && <span aria-hidden="true" className="shrink-0 cursor-grab text-[10px] leading-none tracking-tighter text-slate-300 dark:text-neutral-600">⋮⋮</span>}
        <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-md ${statusChipClass(item.color)}`}>
          <StatusIcon name={item.icon} color={item.color} className="size-3.5" />
        </span>
        {onFavorite !== undefined && <button type="button" disabled={favoriteBusy}
          aria-label={item.favorite ? `Unpin ${item.name}` : `Pin ${item.name}`}
          aria-pressed={item.favorite}
          title={item.favorite ? "Unpin from favorites" : "Pin to favorites"}
          className={`grid size-6 shrink-0 cursor-pointer place-items-center rounded transition-colors disabled:cursor-default disabled:opacity-50 ${
            item.favorite
              ? "text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-500/10"
              : "text-slate-300 hover:bg-slate-100 hover:text-amber-500 dark:text-neutral-600 dark:hover:bg-neutral-800"
          }`}
          onClick={event => { event.preventDefault(); event.stopPropagation(); onFavorite(item); }}>
          <StarIcon aria-hidden="true" className={`size-3.5 ${item.favorite ? "fill-amber-400" : ""}`} />
        </button>}
        <Link to={openPath(item.id)} draggable={false} title={item.name}
           className="truncate font-medium text-indigo-700 hover:underline dark:text-indigo-400">{item.name}</Link>
      </span>
    </td>
    {!compact && <td className="py-2.5 pr-4 text-slate-500 dark:text-neutral-400">{item.revision}</td>}
    <td className="py-2.5 pr-4 text-slate-500 dark:text-neutral-400">
      {run === null ? <span className="text-slate-400 dark:text-neutral-500">Never run</span>
        : <span title={`${new Date(run.createdAt).toLocaleString()} (Run #${run.number})`}
            className="inline-flex flex-wrap items-center gap-x-2">
          <Link to={runHref(openPath(item.id), run.id)} className="hover:underline">Run #{run.number}</Link>
          <span>{formatRelative(run.createdAt)}</span>
          {took !== undefined && <span>{took}</span>}
        </span>}
    </td>
    {hasActions && <td className="py-1 text-right">
      <div className="flex items-center justify-end gap-0.5">
        {onMove !== undefined && <button type="button" aria-label={`Move ${item.name} to a folder`} title="Move to folder…"
          className="grid size-8 cursor-pointer place-items-center rounded-md text-slate-400 transition-colors hover:bg-indigo-50 hover:text-indigo-700 dark:text-neutral-500 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300"
          onClick={event => { event.preventDefault(); event.stopPropagation(); onMove(item); }}>
          <FolderIcon aria-hidden="true" className="size-4" />
        </button>}
        {onDelete !== undefined && <button type="button" aria-label={`Delete ${item.name}`} title="Delete pipeline"
          className="grid size-8 cursor-pointer place-items-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700 dark:text-neutral-500 dark:hover:bg-red-500/10 dark:hover:text-red-300"
          onClick={event => { event.preventDefault(); event.stopPropagation(); onDelete(item); }}>
          <TrashIcon aria-hidden="true" className="size-4" />
        </button>}
      </div>
    </td>}
  </tr>;
}

/** Run page for a pipeline row: the pipeline path plus its run. */
const runHref = (pipelinePath: string, runId: string) => `${pipelinePath}/runs/${encodeURIComponent(runId)}`;
