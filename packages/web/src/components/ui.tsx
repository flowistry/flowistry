import { FlowistryApiError, type BranchCompareType, type PipelineRun, type PortType } from "@flowistry/core";
import Link from "./Link.js";
import { CalendarIcon, CircleXIcon, ErrorIcon, InterruptedIcon, RunningIcon, SuccessIcon } from "./icons.js";

/** Human-readable message from an API failure (unwraps {"error":…} bodies). */
export function apiErrorMessage(err: unknown): string {
  if (err instanceof FlowistryApiError) {
    try {
      const body = JSON.parse(err.body) as { error?: unknown };
      if (typeof body.error === "string") return body.error;
    } catch {
      /* body wasn't JSON */
    }
    return `Request failed (${err.status})`;
  }
  return err instanceof Error ? err.message : "request failed";
}

/** Shared button styles (Azure-DevOps-ish compact actions). */
export const btnPrimary =
  "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-500 disabled:cursor-default disabled:opacity-50";

export const btnSecondary =
  "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-100 disabled:cursor-default disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-neutral-500 dark:hover:bg-neutral-800";

export const btnDanger =
  "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-red-300 dark:border-red-500/40 bg-white dark:bg-neutral-900 px-3.5 text-sm font-medium text-red-700 dark:text-red-400 transition-colors hover:bg-red-50 dark:hover:bg-red-500/10 disabled:cursor-default disabled:opacity-50";

export const btnDangerSolid =
  "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-red-600 px-3.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-red-500 disabled:cursor-default disabled:opacity-50";

export const inputCls =
  "h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-xs outline-none transition-[border-color,box-shadow,background-color] placeholder:text-slate-400 hover:border-slate-400 focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:opacity-70 dark:border-neutral-700 dark:bg-neutral-950/50 dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:hover:border-neutral-600 dark:focus:border-indigo-400 dark:focus:bg-neutral-950/70 dark:focus:ring-indigo-400/20 dark:disabled:bg-neutral-900/40 dark:disabled:text-neutral-400 dark:[color-scheme:dark]";

/** Multi-line counterpart to `inputCls`: auto height with symmetrical vertical padding. */
export const textareaCls =
  "min-h-[4.5rem] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm leading-5 text-slate-900 shadow-xs outline-none transition-[border-color,box-shadow,background-color] placeholder:text-slate-400 hover:border-slate-400 focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:opacity-70 dark:border-neutral-700 dark:bg-neutral-950/50 dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:hover:border-neutral-600 dark:focus:border-indigo-400 dark:focus:bg-neutral-950/70 dark:focus:ring-indigo-400/20 dark:disabled:bg-neutral-900/40 dark:disabled:text-neutral-400 dark:[color-scheme:dark]";

/** Compact duration for run and node timings. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.floor(ms / 60_000)} m ${Math.round((ms % 60_000) / 1000)} s`;
}

/** How long a run took, or how long it has been going while still in flight. */
export function runDuration(run: Pick<PipelineRun, "startedAt" | "finishedAt">, now = Date.now()): string | undefined {
  if (run.startedAt === null) return undefined;
  const began = new Date(run.startedAt).getTime();
  return formatDuration(run.finishedAt === null ? now - began : new Date(run.finishedAt).getTime() - began);
}

/** Short relative time for list rows: "just now", "4 min ago", "3 h ago", then a date. */
export function formatRelative(iso: string, now = Date.now()): string {
  const minutes = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1_440) return `${Math.floor(minutes / 60)} h ago`;
  if (minutes < 43_200) return `${Math.floor(minutes / 1_440)} d ago`;
  return new Date(iso).toLocaleDateString();
}

/** The one vocabulary for run states: icon, colour and label for lists, rows and headers. */
/**
 * The one vocabulary for run states: icon, colour and label for lists, rows and headers.
 * Motion is a flag, not part of `cls`: it belongs on the icon, never on a wrapper holding text.
 */
export const RUN_STATUS: Record<PipelineRun["status"], {
  icon: typeof SuccessIcon; cls: string; label: string; spin?: boolean; pulse?: boolean;
}> = {
  succeeded: { icon: SuccessIcon, cls: "text-emerald-600 dark:text-emerald-400", label: "Succeeded" },
  failed: { icon: ErrorIcon, cls: "text-red-600 dark:text-red-400", label: "Failed" },
  running: { icon: RunningIcon, cls: "text-amber-500", label: "Running", spin: true },
  interrupted: { icon: InterruptedIcon, cls: "text-orange-600 dark:text-orange-400", label: "Interrupted" },
  cancelled: { icon: CircleXIcon, cls: "text-slate-500 dark:text-neutral-400", label: "Cancelled" },
  queued: { icon: CalendarIcon, cls: "text-slate-400 dark:text-neutral-500", label: "Queued", pulse: true },
};

/** Classes for a status icon: its colour plus whatever motion that state carries. */
export function runStatusIconCls(status: { cls: string; spin?: boolean; pulse?: boolean }): string {
  return `${status.cls}${status.spin === true ? " animate-spin" : ""}${status.pulse === true ? " animate-pulse" : ""}`;
}

const textPortStyle = {
  dot: "border-indigo-500", label: "text-indigo-600 dark:text-indigo-400",
  badge: "bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-400/25",
};

/** One palette for value types: `dot` paints canvas ports, `label` paints names, `badge` chips. */
export const PORT_TYPE_STYLE: Record<PortType, { dot: string; label: string; badge: string }> = {
  text: textPortStyle,
  markdown: textPortStyle,
  number: {
    dot: "border-amber-500", label: "text-amber-600 dark:text-amber-400",
    badge: "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/25",
  },
  boolean: {
    dot: "border-emerald-500", label: "text-emerald-600 dark:text-emerald-400",
    badge: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/25",
  },
  image: {
    dot: "border-fuchsia-500", label: "text-fuchsia-600 dark:text-fuchsia-400",
    badge: "bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-600/20 dark:bg-fuchsia-500/10 dark:text-fuchsia-300 dark:ring-fuchsia-400/25",
  },
  date: {
    dot: "border-cyan-500", label: "text-cyan-600 dark:text-cyan-400",
    badge: "bg-cyan-50 text-cyan-700 ring-cyan-600/20 dark:bg-cyan-500/10 dark:text-cyan-300 dark:ring-cyan-400/25",
  },
  json: {
    dot: "border-violet-500", label: "text-violet-600 dark:text-violet-400",
    badge: "bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-400/25",
  },
  array: {
    dot: "border-sky-500", label: "text-sky-700 dark:text-sky-400",
    badge: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/25",
  },
  approval_items: {
    dot: "border-rose-500", label: "text-rose-600 dark:text-rose-400",
    badge: "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-400/25",
  },
  enum: {
    dot: "border-teal-500", label: "text-teal-600 dark:text-teal-400",
    badge: "bg-teal-50 text-teal-700 ring-teal-600/20 dark:bg-teal-500/10 dark:text-teal-300 dark:ring-teal-400/25",
  },
};

/** What a typed If / else comparison value should look like for the chosen value kind. */
export const BRANCH_COMPARE_PLACEHOLDER: Record<BranchCompareType, string> = {
  text: "Text to compare with", textIgnoreCase: "Text to compare with",
  number: "Number to compare with", boolean: "true / false", date: "YYYY-MM-DD",
};

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 px-8 py-10 text-sm text-slate-400 dark:text-neutral-500">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 dark:border-neutral-600 border-t-indigo-500" />
      {label}
    </div>
  );
}

/** "404" card used when an org/project slug doesn't resolve. */
export function NotFound({ what, backTo }: { what: string; backTo: string }) {
  return (
    <div className="px-8 py-10">
      <div className="rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-8 text-center shadow-sm">
        <p className="text-3xl font-semibold text-slate-300 dark:text-neutral-600">404</p>
        <p className="mt-2 text-sm text-slate-600 dark:text-neutral-300">{what}</p>
        <Link to={backTo} className={`${btnSecondary} mt-5`}>
          Back to organizations
        </Link>
      </div>
    </div>
  );
}
