import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { nodeCatalog, type FlowistryClient, type GraphNode, type ModelHttpRequest, type NodeResult, type PipelineRunDetail } from "@flowistry/core";
import { useResource } from "../useResource.js";
import CommentBody from "./CommentBody.js";
import JsonTree, { parseJsonValue, type JsonTreeHandle } from "./JsonTree.js";
import { NODE_ICONS } from "./NodePicker.js";
import { TokenSummary } from "./RunTokenUsage.js";
import { CheckIcon, ChevronDownIcon, CollapseIcon, CopyIcon, ExpandIcon, EyeIcon, XIcon } from "./icons.js";
import { formatDuration } from "./ui.js";

interface Props {
  api: ReturnType<FlowistryClient["pipelines"]>;
  pipelineId: string;
  node: GraphNode;
  step: NodeResult | undefined;
  run: PipelineRunDetail;
  onClose: () => void;
}

const toggle = "cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:text-indigo-700 aria-pressed:bg-white aria-pressed:text-indigo-700 aria-pressed:shadow-sm dark:text-neutral-400 dark:hover:text-indigo-300 dark:aria-pressed:bg-neutral-700 dark:aria-pressed:text-indigo-200";
const treeControl = "inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-indigo-300";

/** A read-only view of the live run snapshot. Do not re-evaluate templates or read the editor draft. */
export default function RunNodeInspector({ node, step, run, onClose, api, pipelineId }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [view, setView] = useState<"Inputs" | "Both" | "Outputs" | "Raw HTTP">("Both");
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  const Icon = NODE_ICONS[node.kind] ?? EyeIcon;
  const active = run.currentNode === node.id;
  const status = step?.error !== undefined ? "Failed"
    : active && run.status === "running" ? "Running"
    : active && run.status === "interrupted" ? "Interrupted"
    : step?.skipped ? "Skipped" : step ? "Executed"
    : run.status === "queued" || run.status === "running" ? "Waiting" : "Not reached";
  const inputs = Object.entries(step?.inputs ?? {});
  const outputs = Object.entries(step?.outputs ?? {});
  const hasBoth = inputs.length > 0 && outputs.length > 0;
  const model = node.kind === "llm" || node.kind === "agent";
  const modes: (typeof view)[] = hasBoth ? ["Inputs", "Both", "Outputs"] : ["Both"];
  if (model) modes.push("Raw HTTP");
  const error = step?.error ?? (status === "Interrupted" ? run.error : null);

  return <dialog ref={dialog} aria-labelledby={titleId} onCancel={onClose}
    onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
    className="m-auto w-[min(90rem,96vw)] max-w-none overflow-hidden rounded-xl bg-white text-slate-900 shadow-2xl backdrop:bg-slate-900/50 backdrop:backdrop-blur-[2px] dark:bg-neutral-900 dark:text-neutral-100 dark:backdrop:bg-black/70">
    <div className="flex h-[86dvh] min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-4 dark:border-neutral-700">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="truncate text-base font-semibold" title={node.label}>{node.label}</h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 dark:text-neutral-400">
            <span>Run #{run.number}</span>
            <span>{nodeCatalog[node.kind]?.label ?? node.kind}</span>
            <span>{status}</span>
            {step?.ms !== undefined && <span>{formatDuration(step.ms)}</span>}
            {step?.iterations !== undefined && <span>{step.iterations} {step.iterations === 1 ? "iteration" : "iterations"}</span>}
          </p>
          {step?.usage && <TokenSummary usage={step.usage} />}
        </div>
        {(hasBoth || model) && <div role="group" aria-label="Show values" className="order-last flex w-full flex-wrap rounded-lg bg-slate-100 p-1 md:order-none md:w-auto dark:bg-neutral-800">
          {modes.map(mode =>
            <button type="button" key={mode} className={`${toggle} flex-1 whitespace-nowrap`} aria-pressed={view === mode}
              onClick={() => setView(mode)}>{!hasBoth && mode === "Both" ? "Values" : mode}</button>)}
        </div>}
        <button type="button" aria-label="Close inspector" onClick={onClose}
          className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-md text-slate-500 hover:bg-slate-100 dark:text-neutral-400 dark:hover:bg-neutral-800">
          <XIcon aria-hidden="true" className="size-5" />
        </button>
      </header>
      {error && <p className="max-h-[22dvh] shrink-0 overflow-auto bg-red-50 px-5 py-3 text-sm whitespace-pre-wrap text-red-700 [overflow-wrap:anywhere] dark:bg-red-500/10 dark:text-red-300">{error}</p>}
      {view === "Raw HTTP" && model
        ? <RequestPane key={`${run.id}:${node.id}`} api={api} pipelineId={pipelineId} run={run} node={node} />
        : !inputs.length && !outputs.length
        ? <p className="m-auto px-6 text-center text-sm text-slate-500 dark:text-neutral-400">
          {status === "Running" ? "Running now. Values will appear when this step finishes."
            : status === "Waiting" ? "Waiting for this node to run."
            : status === "Skipped" ? "Skipped because no active path reached this node."
            : status === "Not reached" ? "This node was not reached in this run."
            : "No inputs or outputs were recorded."}
        </p>
        : <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain bg-slate-50 md:grid md:grid-rows-1 md:overflow-hidden dark:bg-neutral-950 ${
          hasBoth && view === "Both" ? "md:grid-cols-2 md:divide-x md:divide-slate-200 dark:md:divide-neutral-800" : "md:grid-cols-1"
        }`}>
          {inputs.length > 0 && (!hasBoth || view !== "Outputs") && <ValuePane title="Inputs" entries={inputs} />}
          {outputs.length > 0 && (!hasBoth || view !== "Inputs") && <ValuePane title="Outputs" entries={outputs} />}
        </div>}
    </div>
  </dialog>;
}

function RequestPane({ api, pipelineId, run, node }: Pick<Props, "api" | "pipelineId" | "run" | "node">) {
  const [selected, setSelected] = useState<string>();
  const live = run.status === "queued" || run.status === "running";
  const requests = useResource(() => api.modelRequests(pipelineId, run.id, node.id), [api, pipelineId, run.id, node.id, live]);
  useEffect(() => {
    if (!live) return;
    const timer = window.setInterval(requests.reload, 2000);
    return () => window.clearInterval(timer);
  }, [live, requests.reload]);
  const rows = requests.data ?? [];
  const current = rows.find(row => row.id === selected) ?? rows[0];
  const disabled = node.logRawHttp === false;
  return <section aria-label="Raw HTTP" className="flex min-h-0 flex-1 flex-col bg-slate-50 dark:bg-neutral-950">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-200 px-4 py-2 text-xs dark:border-neutral-800">
      <h3 className="text-sm font-semibold">Requests ({rows.length})</h3>
      <span className="text-slate-600 dark:text-neutral-400">Provider calls and responses. Authorization is redacted.</span>
      <button type="button" className={`${treeControl} ml-auto`} onClick={requests.reload}>Refresh</button>
    </div>
    {requests.error && <p role="alert" className="px-4 py-3 text-sm text-red-700 dark:text-red-300">{requests.error}</p>}
    {!current ? <p role="status" className="m-auto px-4 text-center text-sm text-slate-600 dark:text-neutral-400">
      {requests.error ? "" : !requests.data ? "Loading requests…" : disabled
        ? "Raw HTTP logging is disabled for this node. Enable it in the node’s Log tab and run the pipeline again."
        : live ? "Waiting for a provider request…"
          : "No HTTP requests were recorded for this node. Earlier runs have no request history."}
    </p> : <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <div role="group" aria-label="Provider calls" className="flex max-h-36 shrink-0 flex-col gap-1 overflow-y-auto border-b border-slate-200 p-2 md:max-h-none md:w-60 md:border-r md:border-b-0 dark:border-neutral-800">
        {rows.map((row, index) => <button type="button" key={row.id} aria-pressed={current.id === row.id}
          className="cursor-pointer rounded-lg px-3 py-2 text-left text-xs tabular-nums hover:bg-slate-100 aria-pressed:bg-indigo-100 dark:hover:bg-neutral-800 dark:aria-pressed:bg-indigo-500/20"
          onClick={() => setSelected(row.id)}>
          <span className="flex items-center justify-between gap-2 font-medium">
            <span>#{index + 1} {row.method}</span>
            <span className={row.error || (row.status ?? 0) >= 400 ? "text-red-700 dark:text-red-300"
              : row.status ? "text-emerald-700 dark:text-emerald-300" : "text-slate-600 dark:text-neutral-400"}>
              {row.error ?? row.status ?? (live ? "Pending" : "Unknown")}
            </span>
          </span>
          <span className="mt-1 flex justify-between gap-1 text-slate-600 dark:text-neutral-400">
            <time dateTime={row.startedAt} title={new Date(row.startedAt).toLocaleString()}>{new Date(row.startedAt).toLocaleTimeString()}</time>
            {row.durationMs !== null && <span>{formatDuration(row.durationMs)}</span>}
          </span>
        </button>)}
      </div>
      <RequestDetail key={current.id} api={api} pipelineId={pipelineId} runId={run.id} request={current} live={live} />
    </div>}
  </section>;
}

function RequestDetail({ api, pipelineId, runId, request, live }: Pick<Props, "api" | "pipelineId"> & {
  runId: string; request: ModelHttpRequest; live: boolean;
}) {
  const payload = useResource(() => api.modelRequestBody(pipelineId, runId, request.id),
    [api, pipelineId, runId, request.id, request.status, request.responseBytes, request.error]);
  const [copy, setCopy] = useState("Copy request");
  const [copyResponse, setCopyResponse] = useState("Copy response");
  const head = [`${request.method} ${request.url}`, ...Object.entries(request.headers).map(([key, value]) => `${key}: ${value}`)].join("\r\n");
  const responseHeaders = Object.entries(request.responseHeaders ?? {});
  const responseHead = [
    ...(request.status === null ? [] : [`HTTP ${request.status}`]),
    ...responseHeaders.map(([key, value]) => `${key}: ${value}`),
  ].join("\r\n");
  async function copyRequest() {
    if (!payload.data) return;
    try { await navigator.clipboard.writeText(`${head}\r\n\r\n${payload.data.body}`); setCopy("Copied"); }
    catch { setCopy("Copy failed"); }
    window.setTimeout(() => setCopy("Copy request"), 1600);
  }
  async function copyFullResponse() {
    if (!payload.data || payload.data.responseBody === null) return;
    try {
      await navigator.clipboard.writeText(`${responseHead}\r\n\r\n${payload.data.responseBody}`);
      setCopyResponse("Copied");
    } catch { setCopyResponse("Copy failed"); }
    window.setTimeout(() => setCopyResponse("Copy response"), 1600);
  }
  const responseMissing = request.status !== null
    ? "Response body was not recorded for this request."
    : request.error ? `No response: ${request.error}`
      : live ? "Waiting for response…"
        : "No response was recorded.";
  return <div className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-neutral-400">
      <span>{new Date(request.startedAt).toISOString()} / {request.bodyBytes.toLocaleString()} bytes</span>
      <button type="button" className={treeControl} disabled={!payload.data} onClick={() => void copyRequest()}>
        <CopyIcon aria-hidden="true" className="size-3.5" /><span aria-live="polite">{copy}</span>
      </button>
    </div>
    <pre className="rounded-lg border border-slate-200 bg-white p-4 font-mono text-[13px] leading-6 whitespace-pre-wrap [overflow-wrap:anywhere] dark:border-neutral-800 dark:bg-neutral-900">{head}</pre>
    {payload.error ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{payload.error}
      <button type="button" className={treeControl} onClick={payload.reload}>Retry</button></p>
      : payload.data ? <RecordedValue port="Request body" value={payload.data.body} collapsed={false} />
      : <p role="status" className="text-sm">Loading request body…</p>}
    <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-neutral-800">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-neutral-400">
          <h4 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Response</h4>
          {request.status !== null && <span className={`rounded-md px-1.5 py-0.5 font-mono font-medium tabular-nums ${request.status >= 400
            ? "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300"
            : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"}`}>{request.status}</span>}
          {request.durationMs !== null && <span>{formatDuration(request.durationMs)}</span>}
          {request.responseBytes !== null && <span>{request.responseBytes.toLocaleString()} bytes</span>}
        </div>
        <button type="button" className={treeControl} disabled={payload.data?.responseBody == null} onClick={() => void copyFullResponse()}>
          <CopyIcon aria-hidden="true" className="size-3.5" /><span aria-live="polite">{copyResponse}</span>
        </button>
      </div>
      {responseHeaders.length > 0 && <details open className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-slate-600 dark:text-neutral-300">
          Response headers ({responseHeaders.length})
        </summary>
        <pre className="border-t border-slate-200 p-3 font-mono text-xs leading-5 whitespace-pre-wrap [overflow-wrap:anywhere] text-slate-700 dark:border-neutral-800 dark:text-neutral-200">
          {responseHeaders.map(([key, value]) => `${key}: ${value}`).join("\n")}
        </pre>
      </details>}
      {!payload.error && (payload.data
        ? payload.data.responseBody !== null
          ? <RecordedValue port="Response body" value={payload.data.responseBody} collapsed={false} />
          : <p className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-600 dark:border-neutral-700 dark:text-neutral-400">{responseMissing}</p>
        : <p role="status" className="text-xs text-slate-600 dark:text-neutral-400">Loading response…</p>)}
    </div>
  </div>;
}

function ValuePane({ title, entries }: { title: "Inputs" | "Outputs"; entries: [string, string][] }) {
  return <section aria-label={title} className="min-h-0 min-w-0 md:flex md:flex-col">
    <h3 className="flex items-center gap-2 px-4 py-3 text-sm font-semibold sm:px-6">
      {title}
      <span className={`rounded-md px-1.5 py-0.5 text-xs tabular-nums ${title === "Inputs"
        ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
        : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"}`}>{entries.length}</span>
    </h3>
    <div className="min-h-0 space-y-3 px-4 pb-5 sm:px-6 md:overflow-y-auto md:overscroll-contain">
      {entries.map(([port, value]) => <RecordedValue key={port} port={port} value={value}
        collapsed={title === "Outputs" && port === "json" && entries.length > 1} />)}
    </div>
  </section>;
}

/** Keep the packed json copy closed initially. Copy always uses the original, unformatted string. */
const RecordedValue = memo(function RecordedValue({ port, value, collapsed }: {
  port: string; value: string; collapsed: boolean;
}) {
  const [open, setOpen] = useState(!collapsed);
  const [raw, setRaw] = useState<boolean>();
  const [copyState, setCopyState] = useState("Copy");
  const tree = useRef<JsonTreeHandle>(null);
  const json = useMemo(() => open ? parseJsonValue(value, port === "json") : undefined, [open, port, value]);
  const showRaw = raw ?? (json === undefined && (value.length > 100_000 || ["diff", "stat", "stdout", "stderr", "command", "Request body", "Response body"].includes(port)));
  const hasTreeControls = open && value !== "" && json !== undefined && json !== null && typeof json === "object" && !showRaw;
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopyState("Copied"); }
    catch { setCopyState("Copy failed"); }
    window.setTimeout(() => setCopyState("Copy"), 1600);
  }
  return <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
    <div className="flex flex-wrap items-center gap-2 px-3 py-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 py-1 text-left font-mono text-xs font-semibold [overflow-wrap:anywhere]">
        <ChevronDownIcon className={`size-4 shrink-0 text-slate-500 transition-transform duration-150 ${open ? "" : "-rotate-90"}`} aria-hidden="true" />
        {port}
      </button>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
        {open && value !== "" && <div role="group" aria-label={`Display ${port}`} className="flex rounded-lg bg-slate-100 p-0.5 dark:bg-neutral-800">
          <button type="button" className={toggle} aria-pressed={!showRaw} onClick={() => setRaw(false)}>{json === undefined ? "Markdown" : "JSON"}</button>
          <button type="button" className={toggle} aria-pressed={showRaw} onClick={() => setRaw(true)}>Raw</button>
        </div>}
        {hasTreeControls && <div role="group" aria-label={`Tree controls for ${port}`} className="flex items-center gap-0.5">
          <button type="button" className={treeControl} onClick={() => tree.current?.expandAll()}>
            <ExpandIcon aria-hidden="true" className="size-3.5" />Expand all
          </button>
          <button type="button" className={treeControl} onClick={() => tree.current?.collapseAll()}>
            <CollapseIcon aria-hidden="true" className="size-3.5" />Collapse all
          </button>
        </div>}
        <button type="button" aria-label={`Copy ${port}`} title={`Copy original ${port}`} onClick={() => void copy()}
          className="flex h-8 min-w-8 cursor-pointer items-center justify-center gap-1 rounded-md px-1.5 text-xs text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200">
          {copyState === "Copied" ? <CheckIcon className="size-4 text-emerald-500" aria-hidden="true" /> : <CopyIcon className="size-4" aria-hidden="true" />}
          <span aria-live="polite" className={copyState === "Copy" ? "sr-only" : ""}>{copyState}</span>
        </button>
      </div>
    </div>
    {open && <div className="border-t border-slate-100 px-4 py-3 dark:border-neutral-800">
      {value === "" ? <span className="text-sm italic text-slate-500 dark:text-neutral-400">Empty string</span>
        : showRaw ? <pre className="font-mono text-[13px] leading-5 whitespace-pre-wrap text-slate-700 [overflow-wrap:anywhere] dark:text-neutral-200">{value}</pre>
        : json !== undefined ? <JsonTree ref={tree} value={json} hideControls />
        : <CommentBody text={value} />}
    </div>}
  </div>;
});
