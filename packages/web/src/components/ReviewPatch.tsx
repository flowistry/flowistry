import { Fragment, useMemo, useState } from "react";
import { ChevronRight, MessageSquarePlus } from "lucide-react";
import type { ReviewDiff, ReviewEntry } from "@flowistry/core";
import { btnPrimary, btnSecondary, textareaCls } from "./ui.js";

export interface Anchor { path: string; line: number; side: "old" | "new" }

function filesIn(diff: string) {
  return diff.split(/^diff --git /m).filter(Boolean).map(block => {
    const [header, ...lines] = block.replace(/\n$/, "").split("\n");
    const meta = lines.slice(0, lines.findIndex(line => line.startsWith("@@ ")));
    const path = meta.find(s => s.startsWith("+++ b/"))?.slice(6).trimEnd()
      ?? meta.find(s => s.startsWith("--- a/"))?.slice(6).trimEnd() ?? header!;
    let old = 0, next = 0, hunk = false;
    const rows = lines.map(text => {
      const range = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(text);
      if (range) { old = Number(range[1]); next = Number(range[2]); hunk = true; }
      const plus = hunk && text.startsWith("+"), minus = hunk && text.startsWith("-");
      const context = hunk && text.startsWith(" ");
      return { text, plus, minus, old: minus || context ? old++ : null, next: plus || context ? next++ : null };
    });
    return { path, rows, additions: rows.filter(r => r.plus).length, deletions: rows.filter(r => r.minus).length };
  });
}

export default function ReviewPatch({ patch, entries = [], onComment }: {
  patch: ReviewDiff; entries?: ReviewEntry[];
  onComment?: ((anchor: Anchor, text: string) => Promise<boolean>) | undefined;
}) {
  const files = useMemo(() => filesIn(patch.diff), [patch.diff]);
  const [selected, setSelected] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  return <div className="min-w-0 space-y-3">
    <details className="text-sm text-slate-600 dark:text-neutral-300">
      <summary className="cursor-pointer">{files.length} {files.length === 1 ? "file" : "files"} changed · {patch.commits.length} {patch.commits.length === 1 ? "commit" : "commits"}</summary>
      <pre className="mt-2 overflow-auto text-xs">{patch.stat}{"\n"}{patch.commits.join("\n")}</pre>
    </details>
    {!files.length && <p className="text-sm">No file changes in this comparison.</p>}
    {files.map(({ path, rows, additions, deletions }, i) =>
      <details key={i} open={files.length < 8 || i === 0} className="group min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <summary className="flex cursor-pointer list-none items-center gap-2 bg-slate-50 px-3 py-2.5 text-xs dark:bg-neutral-800">
          <ChevronRight className="size-4 shrink-0 group-open:rotate-90" />
          <span className="min-w-0 flex-1 break-all font-mono font-semibold">{path}</span>
          <span className="text-emerald-600 dark:text-emerald-400">+{additions}</span>
          <span className="text-rose-600 dark:text-rose-400">−{deletions}</span>
        </summary>
        <div className="overflow-auto"><div className="w-max min-w-full font-mono text-xs leading-6">
        {rows.map(({ text: code, old, next, plus, minus }, index) => {
          const id = i + "-" + index;
          const line = next ?? old;
          const side = next === null ? "old" : "new";
          const notes = line ? entries.filter(e => e.path === path && e.line === line && e.side === side) : [];
          const tint = plus ? "bg-emerald-50 dark:bg-emerald-950/60" : minus ? "bg-rose-50 dark:bg-rose-950/50"
            : line === null ? "bg-indigo-50/60 text-slate-500 dark:bg-indigo-950/30 dark:text-neutral-400" : "";
          return <Fragment key={index}>
            <div className={"group/line flex items-start hover:ring-1 hover:ring-inset hover:ring-indigo-300 " + tint}>
              <span className="w-12 shrink-0 select-none text-right text-slate-400">{old}</span>
              <span className="w-12 shrink-0 select-none text-right text-slate-400">{next}</span>
              <span className="w-9 shrink-0 text-center">{onComment && line !== null &&
                <button type="button" aria-label={"Comment on " + path + " line " + line}
                  className="cursor-pointer rounded p-1 align-middle text-indigo-500 opacity-40 hover:bg-indigo-100 focus:opacity-100 group-hover/line:opacity-100"
                  onClick={() => { setSelected(id); setText(""); }}><MessageSquarePlus className="size-3.5" /></button>}</span>
              <span className="whitespace-pre pr-6">{code}</span>
            </div>
            {notes.map((e, j) => <div key={j} className="max-w-xl whitespace-pre-wrap break-words border-l-2 border-indigo-500 p-3 font-sans text-sm"><b>{e.author}</b> · {e.text}</div>)}
            {selected === id && line !== null && onComment && <div className="sticky left-0 w-[min(36rem,75vw)] space-y-2 p-3 font-sans">
              <textarea autoFocus className={textareaCls} value={text} onChange={e => setText(e.target.value)} placeholder="Comment on this line…" />
              <div className="flex gap-2">
                <button className={btnPrimary} disabled={busy || !text.trim()} onClick={async () => {
                  setBusy(true);
                  try { if (await onComment({ path, line, side }, text)) setSelected(""); }
                  finally { setBusy(false); }
                }}>Add comment</button>
                <button className={btnSecondary} onClick={() => setSelected("")}>Cancel</button>
              </div>
            </div>}
          </Fragment>;
        })}
        </div></div>
      </details>)}
  </div>;
}
