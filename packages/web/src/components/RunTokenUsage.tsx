import type { NodeResult, TicketRunSummary, TokenUsage } from "@flowistry/core";
import { SparklesIcon } from "./icons.js";

const counters = [
  ["inputTokens", "Input"],
  ["outputTokens", "Output"],
  ["cachedReadTokens", "Cached reads"],
] as const;

function format(value: number | null): string {
  return value === null ? "—" : value.toLocaleString();
}

export function TokenSummary({ usage }: { usage: TokenUsage }) {
  return <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums dark:text-neutral-300">
    <span className="font-medium">Tokens{usage.partial ? " (partial)" : ""}</span>
    {counters.map(([key, label]) => <span key={key}>{label} {format(usage[key])}</span>)}
  </span>;
}

const badgeColors = {
  inputTokens: "bg-indigo-100 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300",
  outputTokens: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  cachedReadTokens: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
};

function TokenBadge({ counter, value }: { counter: keyof typeof badgeColors; value: number | null }) {
  return <span className={`inline-block rounded-md px-2 py-0.5 font-medium whitespace-nowrap tabular-nums ${
    value === null ? "bg-slate-200 text-slate-600 dark:bg-neutral-700 dark:text-neutral-300" : badgeColors[counter]
  }`} title={value === null ? "Not reported by the provider" : undefined}>
    {format(value)}
  </span>;
}

function PartialBadge() {
  return <span title="Only reported counts are included."
    className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Partial</span>;
}

export function NodeTokenUsage({ usage }: { usage: TokenUsage }) {
  return <section className="max-w-sm rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2.5 dark:border-neutral-700 dark:bg-neutral-800/50">
    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-neutral-100">
      <SparklesIcon aria-hidden="true" className="size-3.5 text-indigo-600 dark:text-indigo-400" />
      LLM Usage
      {usage.partial && <span className="ml-auto"><PartialBadge /></span>}
    </h3>
    <dl className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 text-xs">
      {counters.map(([key, label]) => <div key={key} className="contents">
        <dt className="text-slate-600 dark:text-neutral-300" title={key === "cachedReadTokens" ? "Included in input tokens" : undefined}>
          {key === "cachedReadTokens" ? label : `${label} tokens`}
        </dt>
        <dd className="justify-self-end"><TokenBadge counter={key} value={usage[key]} /></dd>
      </div>)}
    </dl>
  </section>;
}

function cachedPercentage(usage: TokenUsage) {
  return !usage.partial && usage.inputTokens !== null && usage.inputTokens > 0 && usage.cachedReadTokens !== null
    ? (usage.cachedReadTokens / usage.inputTokens).toLocaleString(undefined, { style: "percent", maximumFractionDigits: 1 })
    : null;
}

export function TicketTokenUsage({ summary }: { summary: TicketRunSummary }) {
  const { usage, runCount, pipelineCount } = summary;
  const cacheShare = usage && cachedPercentage(usage);
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 dark:text-neutral-400">
        <SparklesIcon aria-hidden="true" className="size-4 text-indigo-600 dark:text-indigo-400" />
        <span className="uppercase">LLM Usage</span>
        {usage?.partial && <PartialBadge />}
      </h2>
      {runCount > 0 && <span className="text-xs text-slate-500 dark:text-neutral-400">
        {format(runCount)} {runCount === 1 ? "run" : "runs"} across {format(pipelineCount)} {pipelineCount === 1 ? "pipeline" : "pipelines"}
      </span>}
    </div>
    {usage === null
      ? <p className="mt-2 text-sm text-slate-500 dark:text-neutral-400">No LLM usage reported yet.</p>
      : <dl className="mt-2 divide-y divide-slate-100 text-sm dark:divide-neutral-800">
        {counters.map(([key, label]) => <div key={key} className="flex flex-wrap items-center justify-between gap-2 py-2 last:pb-0">
          <dt className="text-slate-600 dark:text-neutral-300">
            {key === "cachedReadTokens" ? label : `${label} tokens`}
          </dt>
          <dd className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {key === "cachedReadTokens" && cacheShare !== null &&
              <span className="text-xs text-slate-500 dark:text-neutral-400">{cacheShare} of input</span>}
            <TokenBadge counter={key} value={usage[key]} />
          </dd>
        </div>)}
      </dl>}
  </>;
}

export function RunTokenUsage({ usage, results }: { usage: TokenUsage; results: NodeResult[] }) {
  const nodes = results.flatMap(({ nodeId, label, usage }) => usage ? [{ nodeId, label, usage }] : []);
  const cacheShare = cachedPercentage(usage);
  return <div className="@container">
    <div className="flex flex-col gap-4 @4xl:flex-row @4xl:items-center @4xl:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/30">
          <SparklesIcon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold">
            LLM Usage {usage.partial && <PartialBadge />}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 [overflow-wrap:anywhere] dark:text-neutral-400">
            {nodes.length === 1 ? nodes[0]!.label : `Run total across ${nodes.length} nodes`}
          </p>
        </div>
      </div>
      <dl className="grid gap-2 @md:grid-cols-[1fr_1fr_1.5fr] @md:gap-0 @md:divide-x @md:divide-slate-200 @4xl:w-3/5 @4xl:max-w-3xl @4xl:shrink-0 dark:@md:divide-neutral-700">
        {counters.map(([key, label]) => <div key={key}
          className="flex flex-wrap items-center justify-between gap-1.5 @md:flex-col @md:items-start @md:justify-start @md:px-4 @md:first:pl-0 @md:last:pr-0 @4xl:px-6">
          <dt className="text-xs font-medium text-slate-600 dark:text-neutral-400">
            {key === "cachedReadTokens" ? label : `${label} tokens`}
          </dt>
          <dd className="flex flex-wrap items-center gap-2 text-base">
            <TokenBadge counter={key} value={usage[key]} />
            {key === "cachedReadTokens" && <span className="text-xs whitespace-nowrap text-slate-500 dark:text-neutral-400">
              {cacheShare !== null ? `${cacheShare} of input` : "Included in input"}
            </span>}
          </dd>
        </div>)}
      </dl>
    </div>
    {nodes.length > 1 && <div className="mt-4 overflow-x-auto border-t border-slate-200 pt-3 dark:border-neutral-800">
      <table aria-label="Token usage by node" className="w-full text-right text-sm">
        <thead className="text-xs text-slate-500 dark:text-neutral-400">
          <tr>
            <th scope="col" className="pb-2 text-left font-medium">Node</th>
            {counters.map(([key, label]) =>
              <th key={key} scope="col" className="pb-2 pl-4 font-medium whitespace-nowrap">{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {nodes.map(step => <tr key={step.nodeId} className="border-t border-slate-100 dark:border-neutral-800">
            <th scope="row" className="min-w-24 py-2 text-left font-normal [overflow-wrap:anywhere]">
              {step.label} {step.usage.partial && <PartialBadge />}
            </th>
            {counters.map(([key]) => <td key={key} className="py-2 pl-4">
              <TokenBadge counter={key} value={step.usage[key]} />
            </td>)}
          </tr>)}
        </tbody>
      </table>
    </div>}
    {nodes.some(node => counters.some(([key]) => node.usage[key] === null)) &&
      <p className="mt-2 text-xs text-slate-500 dark:text-neutral-400">A dash means the provider didn’t report a count.</p>}
  </div>;
}
