import { useImperativeHandle, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactNode, type Ref } from "react";
import CommentBody from "./CommentBody.js";
import { BoldIcon, CodeBlockIcon, CodeIcon, EyeIcon, HeadingIcon, ItalicIcon, LinkIcon, ListIcon, QuoteIcon } from "./icons.js";
import type { ImageSource } from "./useDescriptionImages.js";

const tools = [
  ["Heading", HeadingIcon, "## ", ""],
  ["Bold", BoldIcon, "**", "**"],
  ["Italic", ItalicIcon, "_", "_"],
  ["List", ListIcon, "- ", ""],
  ["Quote", QuoteIcon, "> ", ""],
  ["Inline code", CodeIcon, "`", "`"],
  ["Code block", CodeBlockIcon, "```\n", "\n```"],
  ["Link", LinkIcon, "[", "](https://)"],
] as const;
const tool = "inline-flex h-7 cursor-pointer items-center justify-center rounded-md hover:bg-slate-200/80 aria-pressed:bg-indigo-100 aria-pressed:text-indigo-700 disabled:cursor-default disabled:opacity-50 dark:hover:bg-white/10 dark:aria-pressed:bg-indigo-500/20 dark:aria-pressed:text-indigo-200";

type Props = Omit<ComponentPropsWithoutRef<"textarea">, "onChange" | "value"> & {
  label: string; value: string; onChange: (value: string) => void;
  ref?: Ref<HTMLTextAreaElement> | undefined;
  highlight?: ReactNode;
  resolve?: ImageSource;
  embedded?: boolean;
  toolbarEnd?: ReactNode;
};

/** Source stays byte-for-byte editable, including template slots and prompt whitespace. */
export default function MarkdownField({ label, value, onChange, rows = 4, className = "", disabled,
  ref, highlight, resolve, embedded, toolbarEnd, ...props }: Props) {
  const input = useRef<HTMLTextAreaElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState(false);
  useImperativeHandle(ref, () => input.current!, []);
  function sync() {
    if (overlay.current && input.current) overlay.current.scrollTop = input.current.scrollTop;
  }
  useLayoutEffect(sync, [value, highlight]);

  function format(before: string, after: string) {
    const area = input.current!;
    if (area.matches(":disabled")) return;
    const { selectionStart: start, selectionEnd: end } = area;
    const selected = value.slice(start, end);
    const block = !after || before.endsWith("\n");
    const prefix = (block && start && value[start - 1] !== "\n" ? "\n" : "") + before;
    const content = !after ? selected.replaceAll("\n", "\n" + before) : selected;
    const next = value.slice(0, start) + prefix + content + after + value.slice(end);
    if (area.maxLength >= 0 && next.length > area.maxLength) return;
    onChange(next);
    area.focus();
    requestAnimationFrame(() => area.setSelectionRange(start + prefix.length, start + prefix.length + content.length));
  }

  return <div role="group" aria-label={label} className={`min-w-0 text-sm font-normal ${className} ${embedded ? "" :
    "overflow-hidden rounded-lg border border-slate-300 bg-white text-slate-900 transition-colors focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/15 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"}`}>
    <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-slate-50/80 px-1.5 py-1 text-slate-600 dark:border-neutral-800 dark:bg-white/[0.025] dark:text-neutral-300">
      {tools.map(([name, Icon, before, after]) => <button key={name} type="button" className={`${tool} w-7`}
        disabled={disabled} title={name} aria-label={name} onMouseDown={e => e.preventDefault()} onClick={() => format(before, after)}>
        <Icon aria-hidden="true" className="size-3.5" />
      </button>)}
      {toolbarEnd ?? <button type="button" className={`${tool} ml-auto gap-1.5 px-2 text-xs font-medium`}
        disabled={disabled} aria-pressed={preview} onClick={() => setPreview(!preview)}><EyeIcon aria-hidden="true" className="size-3.5" />Preview</button>}
    </div>
    <div className={embedded ? "grid @2xl:grid-cols-2" : ""}>
      <div className="relative min-w-0">
        <textarea {...props} ref={input} aria-label={label} rows={rows} disabled={disabled} value={value}
          className={`block max-h-96 min-h-20 w-full resize-y bg-transparent px-3 py-2 font-mono text-sm leading-6 outline-none placeholder:text-slate-400 dark:placeholder:text-neutral-500 ${highlight ? "text-transparent caret-slate-900 [scrollbar-gutter:stable] dark:caret-neutral-100" : ""}`}
          onScroll={sync} onChange={e => onChange(e.target.value)}
          onKeyDown={e => {
            if (!(e.metaKey || e.ctrlKey) || e.altKey || e.nativeEvent.isComposing) return;
            const key = e.key.toLowerCase();
            if (key === "b" || key === "i") {
              e.preventDefault();
              const marker = key === "b" ? "**" : "_";
              format(marker, marker);
            }
          }} />
        {highlight && <div ref={overlay} aria-hidden="true" className="code-highlight pointer-events-none absolute inset-0 select-none overflow-hidden whitespace-pre-wrap break-words px-3 py-2 font-mono text-sm leading-6 [scrollbar-gutter:stable]">
          {highlight}<span>{"\u200b"}</span>
        </div>}
      </div>
      {(embedded || preview) && <div className={`max-h-96 min-w-0 overflow-y-auto border-t border-slate-200 px-3 py-2 dark:border-neutral-800 ${embedded ? "@2xl:border-t-0 @2xl:border-l" : ""}`}>
        <div className="mb-1 text-xs font-medium text-slate-500 dark:text-neutral-400">{value ? "Preview" : "Nothing to preview"}</div>
        <CommentBody text={value} resolve={resolve} />
      </div>}
    </div>
  </div>;
}
