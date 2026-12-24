import { memo, useImperativeHandle, useMemo, useState, type Ref } from "react";
import { ChevronDownIcon, CollapseIcon, ExpandIcon } from "./icons.js";

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** Explicit JSON ports also accept scalars. Other ports may contain prose or Markdown. */
export function parseJsonValue(text: string, explicit: boolean): JsonValue | undefined {
  if (!explicit && !/^\s*[\[{]/.test(text)) return undefined;
  try { return JSON.parse(text) as JsonValue; }
  catch { return undefined; }
}

const pageSize = 100;
const control = "inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-indigo-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-indigo-300";

export interface JsonTreeHandle {
  expandAll: () => void;
  collapseAll: () => void;
}

export default function JsonTree({ value, compact = false, hideControls = false, ref }: {
  value: JsonValue; compact?: boolean; hideControls?: boolean; ref?: Ref<JsonTreeHandle>;
}) {
  // Only a bulk action resets the tree, so polling the run preserves individual toggles.
  const [tree, setTree] = useState({ depth: compact ? 0 : 2, revision: 0 });
  const reset = (depth: number) => setTree(prev => ({ depth, revision: prev.revision + 1 }));
  useImperativeHandle(ref, () => ({
    expandAll: () => reset(Infinity),
    collapseAll: () => reset(0),
  }), []);
  return <div className="min-w-0">
    {!compact && !hideControls && value !== null && typeof value === "object" && <div className="mb-1 flex flex-wrap justify-end gap-1">
      <button type="button" className={control} onClick={() => reset(Infinity)}>
        <ExpandIcon aria-hidden="true" className="size-3.5" />Expand all
      </button>
      <button type="button" className={control} onClick={() => reset(0)}>
        <CollapseIcon aria-hidden="true" className="size-3.5" />Collapse all
      </button>
    </div>}
    <div className={`code-highlight overflow-x-auto font-mono text-slate-600 dark:text-neutral-300 ${compact ? "text-xs leading-5" : "text-[13px] leading-6"}`}>
      <JsonEntry key={tree.revision} value={value} depth={tree.depth} comma={false} />
    </div>
  </div>;
}

interface EntryProps {
  value: JsonValue;
  name?: string | number;
  depth: number;
  comma: boolean;
}

function JsonEntry({ value, name, depth, comma }: EntryProps) {
  const [expanded, setExpanded] = useState(depth > 0);
  const [limit, setLimit] = useState(pageSize);
  const keys = useMemo(() => value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.keys(value) : [], [value]);
  const label = typeof name === "string" && <><span className="hljs-attr">{JSON.stringify(name)}</span>: </>;
  const suffix = comma ? "," : "";
  if (value === null || typeof value !== "object") {
    const color = value === null ? "text-rose-700 dark:text-rose-300"
      : typeof value === "string" ? "hljs-string" : typeof value === "number" ? "hljs-number" : "hljs-literal";
    return <div className="pl-5 whitespace-pre-wrap [overflow-wrap:anywhere]">
      {label}<span className={color}>{JSON.stringify(value)}</span>{suffix}
    </div>;
  }

  const array = Array.isArray(value);
  const count = array ? value.length : keys.length;
  const [left, right] = array ? ["[", "]"] : ["{", "}"];
  if (!count) return <div className="pl-5 [overflow-wrap:anywhere]">{label}{left}{right}{suffix}</div>;
  const unit = array ? "item" : "key";
  const summary = `${count.toLocaleString()} ${unit}${count === 1 ? "" : "s"}`;
  return <div>
    <button type="button" aria-expanded={expanded}
      aria-label={`${expanded ? "Collapse" : "Expand"} ${name ?? "JSON"} (${summary})`}
      onClick={() => setExpanded(open => !open)}
      className="flex w-full cursor-pointer items-start rounded text-left hover:bg-slate-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-500 dark:hover:bg-neutral-800">
      <ChevronDownIcon className={`mt-1 mr-1 size-4 shrink-0 text-slate-500 dark:text-neutral-400 ${expanded ? "" : "-rotate-90"}`} aria-hidden="true" />
      <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{label}{left}{!expanded && <>
        <span className="px-1.5 text-slate-500 dark:text-neutral-400">{summary}</span>{right}{suffix}
      </>}</span>
    </button>
    {expanded && <>
      <div className="ml-2 border-l border-slate-200 pl-2 dark:border-neutral-700">
        {Array.from({ length: Math.min(limit, count) }, (_, i) => {
          const key = array ? i : keys[i]!;
          const child = array ? value[i]! : value[key]!;
          return <JsonEntry key={key} name={key} value={child} depth={depth - 1} comma={i < count - 1} />;
        })}
        {count > limit && <button type="button" className={control} onClick={() => setLimit(n => n + pageSize)}>
          Show {Math.min(pageSize, count - limit)} more ({count - limit} remaining)
        </button>}
      </div>
      <div className="pl-5">{right}{suffix}</div>
    </>}
  </div>;
}

/** Compact run previews share the same tree without re-parsing unchanged payloads on each poll. */
export const PackedJson = memo(function PackedJson({ text }: { text: string }) {
  const value = useMemo(() => parseJsonValue(text, true), [text]);
  return value === undefined
    ? <code className="whitespace-pre-wrap [overflow-wrap:anywhere]">{text || "“” empty"}</code>
    : <JsonTree value={value} compact />;
});
