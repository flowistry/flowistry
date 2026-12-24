import { useEffect, useMemo, useState } from "react";
import type { AuthContext, FlowistryClient, Organization, Project, RunLogEntry } from "@flowistry/core";
import { paths } from "../router.js";
import { useResource } from "../useResource.js";
import Alert from "../components/Alert.js";
import EmptyState from "../components/EmptyState.js";
import Link from "../components/Link.js";
import PageHeader from "../components/PageHeader.js";
import { ActivityIcon, ChevronDownIcon, CopyIcon, EyeIcon, RunningIcon } from "../components/icons.js";
import { btnSecondary, formatRelative, Loading, RUN_STATUS, runStatusIconCls } from "../components/ui.js";

interface Props { client: FlowistryClient; ctx: AuthContext; org: Organization; project: Project; }

const shortDate = (iso: string): string => new Date(iso).toLocaleString(undefined, {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
});

const logStats = (log: string): string => {
  if (log === "") return "no output";
  const lines = log.split("\n").length - (log.endsWith("\n") ? 1 : 0);
  const bytes = new TextEncoder().encode(log).byteLength;
  const size = bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KiB` : `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  return `${lines} line${lines === 1 ? "" : "s"} · ${size}`;
};

/**
 * Project-wide run logs: every recent pipeline run on the left, its captured runner log on the
 * right. Live runs refresh on their own while the page stays open.
 */
export default function RunLogsPage({ client, org, project }: Props) {
  const api = useMemo(() => client.runLogs(org.slug, project.id), [client, org.slug, project.id]);
  const logs = useResource(() => api.list(), [api]);
  const entries = logs.data ?? [];
  const [pipelineFilter, setPipelineFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const pipelines = useMemo(() => {
    const seen = new Map<string, string>();
    for (const entry of entries) if (!seen.has(entry.pipelineId)) seen.set(entry.pipelineId, entry.pipelineName);
    return [...seen.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [entries]);
  const visible = pipelineFilter === "" ? entries : entries.filter(entry => entry.pipelineId === pipelineFilter);
  const selected = visible.find(entry => entry.id === selectedId) ?? visible[0];
  const active = entries.some(entry => entry.status === "queued" || entry.status === "running");

  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(logs.reload, 1500);
    return () => window.clearTimeout(timer);
  }, [active, logs.reload]);

  useEffect(() => { setCopied(false); }, [selected?.id]);

  async function copyLog() {
    if (selected === undefined || selected.log === "") return;
    try {
      await navigator.clipboard.writeText(selected.log);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard may be unavailable */ }
  }

  return <>
    <PageHeader icon={ActivityIcon}
      crumbs={[{ label: org.name, to: paths.org(org.slug) }, { label: "Products", to: paths.org(org.slug, "projects") }, { label: project.productName, to: paths.product(org.slug, project.productSlug) },
        { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) }, { label: "Run logs" }]}
      title="Run logs" subtitle={`${project.name} · logs written by pipeline runs and Log nodes`}
      actions={<button type="button" className={btnSecondary} disabled={logs.data === undefined} onClick={logs.reload}>
        <RunningIcon aria-hidden="true" className={`size-4 ${active ? "animate-spin text-indigo-500" : "text-slate-400 dark:text-neutral-500"}`} />
        Refresh
      </button>} />
    <div className="px-4 py-6 sm:px-8">
      {logs.error !== null && <Alert variant="error">{logs.error}</Alert>}
      {logs.data === undefined && logs.error === null && <Loading label="Loading run logs…" />}
      {logs.data !== undefined && entries.length === 0 && <EmptyState icon={ActivityIcon} title="No run logs yet"
        description="Run a pipeline with a Log node or Run command to see its log here." />}
      {entries.length > 0 && <div className="grid items-start gap-5 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <aside className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-neutral-800 dark:bg-neutral-900 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto">
          <div className="px-1.5 pb-1.5 pt-1">
            <label className="relative block">
              <span className="sr-only">Filter by pipeline</span>
              <select className="h-9 w-full appearance-none rounded-md border border-slate-300 bg-white px-3 pr-8 text-sm text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-200 dark:focus:ring-indigo-500/20"
                value={pipelineFilter} onChange={e => { setPipelineFilter(e.target.value); setSelectedId(null); }}>
                <option value="">All pipelines</option>
                {pipelineFilter !== "" && !pipelines.some(pipeline => pipeline.id === pipelineFilter) &&
                  <option value={pipelineFilter}>Missing pipeline</option>}
                {pipelines.map(pipeline => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
              </select>
              <ChevronDownIcon aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400 dark:text-neutral-500" />
            </label>
          </div>
          <ul className="space-y-0.5" aria-label="Runs">
            {visible.map(entry => {
              const status = RUN_STATUS[entry.status];
              const StatusIcon = status.icon;
              const isSelected = selected?.id === entry.id;
              return <li key={entry.id}>
                <button type="button" onClick={() => setSelectedId(entry.id)}
                  className={`w-full cursor-pointer rounded-lg px-2.5 py-2 text-left transition-colors ${
                    isSelected
                      ? "bg-indigo-50 ring-1 ring-indigo-200 dark:bg-indigo-500/10 dark:ring-indigo-500/30"
                      : "hover:bg-slate-100 dark:hover:bg-neutral-800"}`}>
                  <div className="flex items-center gap-2">
                    <span className={`min-w-0 flex-1 truncate text-sm font-medium ${isSelected ? "text-indigo-700 dark:text-indigo-300" : "text-slate-800 dark:text-neutral-200"}`}>
                      {entry.pipelineName}</span>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400 dark:text-neutral-500">#{entry.number}</span>
                    <StatusIcon aria-hidden="true" className={`size-3.5 shrink-0 ${runStatusIconCls(status)}`} />
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500 dark:text-neutral-400">
                    <span className="truncate">{shortDate(entry.createdAt)}</span>
                    <span className="ml-auto shrink-0 truncate">{logStats(entry.log)}</span>
                  </div>
                </button>
              </li>;
            })}
            {visible.length === 0 && <li className="px-2.5 py-3 text-xs italic text-slate-400 dark:text-neutral-500">
              No runs for this pipeline yet.</li>}
          </ul>
        </aside>

        {selected !== undefined && <section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-wrap items-start gap-3 border-b border-slate-100 px-4 py-3 dark:border-neutral-800">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h2 className="truncate text-base font-semibold text-slate-900 dark:text-neutral-100">{selected.pipelineName}</h2>
                <span className="font-mono text-sm text-slate-500 dark:text-neutral-400">Run #{selected.number}</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">
                  {RUN_STATUS[selected.status].label}</span>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
                {new Date(selected.createdAt).toLocaleString()}
                {selected.startedAt !== null && ` · started ${formatRelative(selected.startedAt)}`}
                {selected.finishedAt !== null && ` · finished ${formatRelative(selected.finishedAt)}`}
                {` · ${logStats(selected.log)}`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" className={`${btnSecondary} h-8 px-2.5 text-xs`} disabled={selected.log === ""} onClick={() => void copyLog()}>
                <CopyIcon aria-hidden="true" className="size-3.5" />{copied ? "Copied" : "Copy"}
              </button>
              <Link to={paths.pipelineRun(org.slug, project.productSlug, project.slug, selected.pipelineId, selected.id)}
                className={`${btnSecondary} h-8 px-2.5 text-xs`}>
                <EyeIcon aria-hidden="true" className="size-3.5" />Open run
              </Link>
            </div>
          </div>
          {selected.error !== null && selected.error !== "" && <div className="px-4 pt-3">
            <Alert variant="error">{selected.error}</Alert>
          </div>}
          {selected.log === ""
            ? <div className="px-4 py-10 text-center text-sm text-slate-500 dark:text-neutral-400">
              This run has not written any log output yet.
              {selected.status === "running" && <p className="mt-1 text-xs text-slate-400 dark:text-neutral-500">Live output appears here while the run is in flight.</p>}
            </div>
            : <pre className="max-h-[calc(100dvh-16rem)] min-h-72 overflow-auto whitespace-pre-wrap break-words rounded-b-xl bg-slate-950 p-4 font-mono text-xs leading-5 text-slate-100">{selected.log}</pre>}
        </section>}
      </div>}
    </div>
  </>;
}
