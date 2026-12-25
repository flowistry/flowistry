import { useMemo, useState, type PointerEvent } from "react";
import type { RunnerMetricSample } from "@flowistry/core";
import { formatDuration } from "./ui.js";

const CHART_WIDTH = 260;
const CHART_HEIGHT = 120;
const PAD_X = 3;
const PAD_Y = 12;
const BASE_Y = CHART_HEIGHT - 1;

function parseTimestamp(value: string | null): number {
  if (value === null) return Number.NaN;
  return Date.parse(value.replace(" ", "T"));
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB", "PB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const text = value >= 100 ? Math.round(value).toString() : value >= 10 ? value.toFixed(1) : value.toFixed(2);
  return `${text} ${units[unit]}`;
}

interface ChartPoint {
  atMs: number;
  value: number;
}

interface ChartGeometry {
  points: ChartPoint[];
  xs: number[];
  ys: number[];
  linePath: string;
  areaPath: string;
  maxValue: number;
}

function buildGeometry(points: ChartPoint[], domainStart: number, domainEnd: number): ChartGeometry | null {
  if (points.length === 0) return null;
  const maxValue = Math.max(1, ...points.map(point => point.value));
  const yMax = maxValue * 1.15;
  const usableW = CHART_WIDTH - PAD_X * 2;
  const usableH = CHART_HEIGHT - PAD_Y * 2;
  const span = domainEnd - domainStart;
  const xs = points.map(point => {
    if (span <= 0) return CHART_WIDTH / 2;
    const ratio = Math.min(1, Math.max(0, (point.atMs - domainStart) / span));
    return PAD_X + ratio * usableW;
  });
  const ys = points.map(point => CHART_HEIGHT - PAD_Y - (Math.max(0, point.value) / yMax) * usableH);
  const linePath = points.map((_, index) => `${index === 0 ? "M" : "L"}${xs[index]!.toFixed(1)} ${ys[index]!.toFixed(1)}`).join(" ");
  const firstX = xs[0]!;
  const lastX = xs[xs.length - 1]!;
  const areaPath = points.length === 1
    ? ""
    : `${linePath} L ${lastX.toFixed(1)} ${BASE_Y} L ${firstX.toFixed(1)} ${BASE_Y} Z`;
  return { points, xs, ys, linePath, areaPath, maxValue };
}

function MetricChart({ title, points, domainStart, domainEnd, valueLabel, subLabel, colorClass }: {
  title: string;
  points: ChartPoint[];
  domainStart: number;
  domainEnd: number;
  valueLabel: (value: number) => string;
  subLabel: string;
  colorClass: string;
}) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const geometry = useMemo(() => buildGeometry(points, domainStart, domainEnd), [points, domainStart, domainEnd]);
  if (geometry === null) return null;
  const { xs, ys, linePath, areaPath } = geometry;
  const latest = points[points.length - 1]!;
  const peak = Math.max(...points.map(point => point.value));
  const activeIndex = hoverIndex !== null && hoverIndex < points.length ? hoverIndex : null;
  const activePoint = activeIndex !== null ? points[activeIndex]! : null;
  const activeX = activeIndex !== null ? xs[activeIndex]! : null;
  const activeY = activeIndex !== null ? ys[activeIndex]! : null;
  const activeOffset = activePoint !== null ? Math.max(0, activePoint.atMs - domainStart) : 0;
  const durationLabel = formatDuration(Math.max(0, domainEnd - domainStart));
  const activeXPct = activeX !== null ? (activeX / CHART_WIDTH) * 100 : 0;
  const activeYPct = activeY !== null ? (activeY / CHART_HEIGHT) * 100 : 0;
  const tooltipShiftX = activeXPct < 15 ? "0%" : activeXPct > 85 ? "-100%" : "-50%";
  const tooltipAbove = activeYPct > 35;

  function onPointerMove(event: PointerEvent<HTMLDivElement>): void {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < xs.length; index += 1) {
      const pointRatio = (xs[index]! - PAD_X) / (CHART_WIDTH - PAD_X * 2);
      const distance = Math.abs(pointRatio - ratio);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    setHoverIndex(best);
  }

  return <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-2.5 dark:border-neutral-800 dark:bg-neutral-950/40">
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">{title}</span>
      <span className={`font-mono text-[11px] font-semibold ${colorClass}`}>
        {valueLabel(activePoint !== null ? activePoint.value : latest.value)}
      </span>
    </div>
    <div className="relative mt-1.5 h-32 cursor-crosshair touch-none select-none" onPointerMove={onPointerMove} onPointerLeave={() => setHoverIndex(null)}>
      <svg viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} preserveAspectRatio="none"
        role="img" aria-label={`${title} usage over the run`} className={`h-full w-full overflow-visible ${colorClass}`}>
        <line x1="0" x2={CHART_WIDTH} y1={BASE_Y} y2={BASE_Y} strokeWidth={1}
          vectorEffect="non-scaling-stroke" className="stroke-slate-200 dark:stroke-neutral-800" />
        {areaPath !== "" && <path d={areaPath} fill="currentColor" fillOpacity={0.14} />}
        <path d={linePath} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round"
          vectorEffect="non-scaling-stroke" />
        {points.length === 1 && <circle cx={xs[0]} cy={ys[0]} r={2.75} fill="currentColor" />}
        {activeX !== null && activeY !== null && <>
          <line x1={activeX} x2={activeX} y1={0} y2={BASE_Y} strokeWidth={1}
            vectorEffect="non-scaling-stroke" className="stroke-slate-400/70 dark:stroke-neutral-500" />
          <circle cx={activeX} cy={activeY} r={2.75} fill="currentColor" />
        </>}
      </svg>
      {activePoint !== null && activeX !== null && activeY !== null && <div
        role="status"
        className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-1 text-left shadow-md dark:border-neutral-700 dark:bg-neutral-900"
        style={{
          left: `${activeXPct}%`,
          top: `${activeYPct}%`,
          transform: `translate(${tooltipShiftX}, ${tooltipAbove ? "calc(-100% - 8px)" : "8px"})`,
        }}>
        <span className="block font-mono text-[11px] font-semibold text-slate-800 dark:text-neutral-100">{valueLabel(activePoint.value)}</span>
        <span className="block font-mono text-[10px] text-slate-500 dark:text-neutral-400">+{formatDuration(activeOffset)}</span>
      </div>}
    </div>
    <div className="mt-1 flex items-baseline justify-between gap-2 text-[10px] text-slate-400 dark:text-neutral-500">
      <span className="truncate">
        {activePoint !== null
          ? `at +${formatDuration(activeOffset)}, peak ${valueLabel(peak)}`
          : `peak ${valueLabel(peak)}`}
      </span>
      <span className="flex shrink-0 items-center gap-2 truncate text-right font-mono">
        <span>{subLabel}</span><span>{durationLabel}</span>
      </span>
    </div>
  </div>;
}

export default function RunResourceCharts({ metrics, startedAt, finishedAt }: {
  metrics: RunnerMetricSample[];
  startedAt: string | null;
  finishedAt: string | null;
}) {
  const parsed = useMemo(() => {
    const timed = metrics
      .map(sample => ({ sample, atMs: parseTimestamp(sample.at) }))
      .filter(entry => Number.isFinite(entry.atMs))
      .sort((a, b) => a.atMs - b.atMs);
    if (timed.length === 0) return null;
    const first = timed[0]!.atMs;
    const last = timed[timed.length - 1]!.atMs;
    const parsedStart = parseTimestamp(startedAt);
    const parsedEnd = parseTimestamp(finishedAt);
    const domainStart = Number.isFinite(parsedStart) ? Math.min(parsedStart, first) : first;
    const candidateEnd = Number.isFinite(parsedEnd) ? Math.max(parsedEnd, last) : last;
    const domainEnd = candidateEnd > domainStart ? candidateEnd : domainStart + 1_000;
    const memoryPoints: ChartPoint[] = timed.map(({ sample, atMs }) => ({ atMs, value: sample.memoryUsedBytes }));
    const storagePoints: ChartPoint[] = timed
      .filter(({ sample }) => sample.workspaceBytes !== null)
      .map(({ sample, atMs }) => ({ atMs, value: sample.workspaceBytes! }));
    const memoryLimit = [...timed]
      .reverse()
      .map(({ sample }) => sample.memoryLimitBytes)
      .find(limit => limit !== null) ?? null;
    const diskAvailable = [...timed]
      .reverse()
      .map(({ sample }) => sample.diskAvailableBytes)
      .find(available => available !== null) ?? null;
    return {
      domainStart, domainEnd, memoryPoints, storagePoints,
      memoryLimit, diskAvailable,
    };
  }, [metrics, startedAt, finishedAt]);

  if (parsed === null) return null;
  const memorySub = parsed.memoryLimit !== null ? `limit ${formatBytes(parsed.memoryLimit)}` : "no limit";
  const storageSub = parsed.diskAvailable !== null ? `disk free ${formatBytes(parsed.diskAvailable)}` : "workspace";
  return <div className="mt-2 space-y-2">
    <MetricChart title="Memory" points={parsed.memoryPoints}
      domainStart={parsed.domainStart} domainEnd={parsed.domainEnd}
      valueLabel={value => formatBytes(value)} subLabel={memorySub}
      colorClass="text-indigo-500 dark:text-indigo-400" />
    {parsed.storagePoints.length > 0 && <MetricChart title="Workspace storage" points={parsed.storagePoints}
      domainStart={parsed.domainStart} domainEnd={parsed.domainEnd}
      valueLabel={value => formatBytes(value)} subLabel={storageSub}
      colorClass="text-cyan-600 dark:text-cyan-400" />}
  </div>;
}
