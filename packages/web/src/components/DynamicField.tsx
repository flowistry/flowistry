import MarkdownEditor from "./MarkdownEditor.js";
import type { ImageSource } from "./useDescriptionImages.js";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  checkTemplate, dynamicField, fieldText, hasSlots, isTemplate, parseTemplate, previewTemplate,
  type DynamicText, type PortType, type PromptTemplate,
} from "@flowistry/core";
import { BookOpenIcon, ChevronRightIcon, ExpressionIcon, PlusIcon } from "./icons.js";
import { highlightCodeTokens } from "./codeHighlight.js";
import { inputCls, PORT_TYPE_STYLE } from "./ui.js";
import Markdown from "./Markdown.js";

/** Long previews are cut here; the field itself holds the whole text. */
const PREVIEW_LIMIT = 600;
/** Input values are one line in the panel, so they are cut far sooner than a preview. */
const VALUE_LIMIT = 80;

const clip = (text: string, limit: number) => (text.length > limit ? `${text.slice(0, limit)}…` : text);

const btnSmall = "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-default disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800";

const TEMPLATE_VAR = /\$[A-Za-z][A-Za-z0-9_-]*|\$(?=\()/g;

/** Splits plain JS tokens so `$title`-style template variables get their own color. */
function renderTemplateVars(text: string, key: string): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(TEMPLATE_VAR)) {
    const index = match.index ?? 0;
    if (index > last) out.push(text.slice(last, index));
    out.push(<span key={`${key}-v${out.length}`} className="template-var">{match[0]}</span>);
    last = index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.length === 0 ? text : out;
}

function highlightTemplateCode(code: string, partIndex: number): ReactNode[] {
  return highlightCodeTokens(code, "javascript").map((token, tokenIndex) => {
    if (token.className !== "")
      return <span key={`${partIndex}-${tokenIndex}`} className={token.className}>{token.text}</span>;
    return <span key={`${partIndex}-${tokenIndex}`}>
      {renderTemplateVars(token.text, `${partIndex}-${tokenIndex}`)}
    </span>;
  });
}

/** Renders a DynamicText template: literal text, indigo `{{ }}` delimiters and JS-highlighted slots. */
function renderTemplateHighlight(text: string): ReactNode {
  return parseTemplate(text).flatMap((part, index) => part.kind === "text"
    ? [<span key={`text-${index}`}>{part.value}</span>]
    : [
      <span key={`open-${index}`} className="template-brace">{"{{"}</span>,
      ...highlightTemplateCode(part.value, index),
      <span key={`close-${index}`} className="template-brace">{"}}"}</span>,
    ]);
}

interface Props {
  label: string;
  value: DynamicText | undefined;
  onChange: (next: DynamicText | undefined) => void;
  multiline?: boolean;
  /** Render a rich Markdown editor for Markdown-formatted content (defaults to a plain text editor). */
  markdown?: boolean;
  /** Upload/paste a Markdown image. Without this the Markdown editor stays text-only. */
  addImage?: ((file: File) => string | Promise<string>) | undefined;
  /** Resolves a Markdown image URL to a preview source (for staged uploads). */
  resolve?: ImageSource | undefined;
  /** Commands and structured data keep a plain code editor. */
  code?: boolean;
  rows?: number;
  placeholder?: string;
  /** The project's saved snippets: insert one, or offer this field's text to the library. */
  library?: { items: PromptTemplate[]; create: (name: string, text: string) => Promise<void> } | undefined;
  /** Hands the popup this field's insert function, so its input list can write here. */
  onInsert?: (insert: ((token: string) => void) | undefined) => void;
  /** Tells the popup this field is the one to insert into. */
  onFocusField?: () => void;
  /** Start an empty field in Expression mode — a prompt is almost always a template. */
  expressionByDefault?: boolean;
  /** Hide the label and library/mode row when a parent control already owns them. */
  hideLabel?: boolean;
  /** Hide just the Text/Expression mode switch when the parent selects the mode itself. */
  hideModeSwitch?: boolean;
}

/**
 * A node text field that is either literal or a `{{ … }}` template over the values wired into that
 * node. The values themselves are listed by `NodeInputs` beside it, and `NodePreview` shows the
 * same text filled in — this component is the writing half only.
 *
 * Expressions compute, nodes act: a slot can reshape text (`{{ $title.toUpperCase() }}`) but cannot
 * reach outside the run, which is why there is no fetch or database call to configure here.
 */
export function DynamicField({
  label, value, onChange, multiline = false, markdown = false, addImage, resolve, code = false, rows = 4, placeholder, library, onInsert, onFocusField,
  expressionByDefault = false, hideLabel = false, hideModeSwitch = false,
}: Props) {
  const text = fieldText(value);
  const dynamic = isTemplate(value);
  // An empty field has no stored value, but the chosen mode still has to stick. Keeping it here
  // means switching to Expression never writes an empty template — which would count as a written
  // prompt and quietly drop the node's `prompt` port.
  const [emptyMode, setEmptyMode] = useState(dynamic || expressionByDefault);
  const expression = text === "" ? emptyMode : dynamic;
  const control = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const hold = (el: HTMLInputElement | HTMLTextAreaElement | null) => { control.current = el; };
  const highlight = useRef<HTMLDivElement>(null);
  const highlighted = useMemo(() => (expression ? renderTemplateHighlight(text) : null), [expression, text]);

  /** Mirrors the editable control's scroll onto the highlight layer behind the text. */
  function syncScroll(el: HTMLElement | null = control.current) {
    const layer = highlight.current;
    if (el === null || layer === null) return;
    layer.scrollTop = el.scrollTop;
    layer.scrollLeft = el.scrollLeft;
  }
  useEffect(() => { syncScroll(); }, [text, expression, multiline]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [savedName, setSavedName] = useState("");
  const [saving, setSaving] = useState(false);
  const [libraryError, setLibraryError] = useState("");
  const problem = expression ? checkTemplate(value, label) : null;

  /** Puts `token` at the cursor; text that brings `{{ }}` with it switches the field to a template. */
  function insert(token: string) {
    const el = control.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    const next = text.slice(0, start) + token + text.slice(end);
    onChange(dynamicField(next, expression || hasSlots(next)));
    if (el === null) return;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }
  onInsert?.(insert);

  /** Switches the stored value between literal text and a template. */
  function setExpression(on: boolean) {
    if (text === "") { setEmptyMode(on); onChange(undefined); return; }
    onChange(on ? { text, dynamic: true } : text);
  }

  async function saveToLibrary() {
    if (library === undefined) return;
    setSaving(true); setLibraryError("");
    try {
      await library.create(savedName.trim(), text);
      setSavedName("");
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : "Could not save that template.");
    } finally { setSaving(false); }
  }

  const controlStyle = expression ? { color: "transparent" as const } : undefined;
  const handleChange = (next: string) => {
    onChange(dynamicField(next, expression));
    requestAnimationFrame(() => syncScroll());
  };
  const fieldControl = multiline
    ? <textarea ref={hold} aria-label={label} onFocus={onFocusField} className={`${inputCls} h-auto py-2 font-mono text-xs leading-5 ${
        expression ? "caret-slate-900 dark:caret-neutral-100" : ""}`}
        style={controlStyle} rows={rows} maxLength={8000} value={text} placeholder={placeholder}
        onScroll={e => syncScroll(e.currentTarget)}
        onChange={e => handleChange(e.target.value)} />
    : <input ref={hold} aria-label={label} onFocus={onFocusField} className={`${inputCls} font-mono text-xs ${
        expression ? "caret-slate-900 dark:caret-neutral-100" : ""}`}
        style={controlStyle} maxLength={8000} value={text} placeholder={placeholder}
        onScroll={e => syncScroll(e.currentTarget)}
        onChange={e => handleChange(e.target.value)} />;
  const field = multiline && !code && markdown && !expression
    ? <div onFocus={onFocusField}><MarkdownEditor label={label} body={text} placeholder={placeholder}
        limit={8000} addImage={addImage} resolve={resolve} onChange={handleChange} /></div>
    : expression
    ? <div className="relative">
        {fieldControl}
        <div ref={highlight} aria-hidden="true"
          className={`code-highlight pointer-events-none absolute inset-px select-none overflow-hidden font-mono text-xs text-slate-900 dark:text-neutral-100 ${
            multiline ? "whitespace-pre-wrap break-words px-3 py-2 leading-5" : "whitespace-pre px-3 leading-[34px]"
          }`}>
          {highlighted}<span>{"\u200b"}</span>
        </div>
      </div>
    : fieldControl;

  return <div className="text-sm">
    {!hideLabel && <div className="flex items-center gap-2">
      <span className="flex-1 text-[13px] font-medium text-slate-700 dark:text-neutral-200">{label}</span>
      {!hideModeSwitch && library !== undefined && <button type="button" aria-expanded={libraryOpen} title="Template library"
        aria-label={`Template library for ${label}`}
        className={`grid size-7 cursor-pointer place-items-center rounded-md border transition-colors ${
          libraryOpen
            ? "border-indigo-400 text-indigo-600 dark:border-indigo-500/60 dark:text-indigo-300"
            : "border-slate-300 text-slate-500 hover:bg-slate-50 dark:border-neutral-600 dark:text-neutral-400 dark:hover:bg-neutral-800"}`}
        onClick={() => { setLibraryOpen(open => !open); setLibraryError(""); }}>
        <BookOpenIcon aria-hidden="true" className="size-3.5" /></button>}
      {!hideModeSwitch && <div role="tablist" aria-label={`Input mode for ${label}`}
        className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-neutral-700 dark:bg-neutral-800/60">
        <button type="button" role="tab" aria-selected={!expression} title="Plain text — sent exactly as written"
          className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
            expression
              ? "text-slate-500 hover:bg-white/60 hover:text-slate-700 dark:text-neutral-400 dark:hover:bg-neutral-700/60 dark:hover:text-neutral-200"
              : "bg-white text-slate-800 shadow-sm ring-1 ring-slate-200/70 dark:bg-neutral-900 dark:text-neutral-100 dark:ring-neutral-700"}`}
          onClick={() => setExpression(false)}>Text</button>
        <button type="button" role="tab" aria-selected={expression} title="Expression — each {{ … }} slot runs as JavaScript"
          className={`cursor-pointer rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
            expression
              ? "bg-white text-indigo-700 shadow-sm ring-1 ring-indigo-200 dark:bg-neutral-900 dark:text-indigo-300 dark:ring-indigo-500/40"
              : "text-slate-500 hover:bg-white/60 hover:text-slate-700 dark:text-neutral-400 dark:hover:bg-neutral-700/60 dark:hover:text-neutral-200"}`}
          onClick={() => setExpression(true)}>
          <span className="inline-flex items-center gap-1">
            <ExpressionIcon aria-hidden="true" className="size-3" />Expression</span></button>
      </div>}
    </div>}
    <div className={hideLabel ? "" : "mt-1"}>{field}</div>
    {/* The library opens in either mode: a saved prompt is how a plain field becomes a template. */}
    {library !== undefined && libraryOpen && <div className="mt-2 rounded-md border border-slate-200 bg-slate-50/70 p-2 dark:border-neutral-700 dark:bg-neutral-800/50">
      <p className="text-[11px] uppercase tracking-wide text-slate-400 dark:text-neutral-500">Saved in this project</p>
      {library.items.length === 0
        ? <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">Nothing saved yet — write a prompt once, keep it here.</p>
        : <ul className="mt-1 space-y-1">
          {library.items.map(item => <li key={item.id}>
            <button type="button" title={item.text}
              className="w-full cursor-pointer rounded border border-slate-200 bg-white px-2 py-1 text-left transition-colors hover:border-indigo-300 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:border-indigo-500/50"
              onClick={() => { insert(item.text); setLibraryOpen(false); }}>
              <span className="flex items-baseline gap-2">
                <span className="truncate text-xs font-medium text-slate-700 dark:text-neutral-200">{item.name}</span>
                {item.text === text && <span className="shrink-0 text-[10px] text-emerald-600 dark:text-emerald-400">in use</span>}
              </span>
              <span className="block truncate font-mono text-[11px] text-slate-500 dark:text-neutral-400">{item.text}</span>
            </button>
          </li>)}
        </ul>}
      <div className="mt-2 flex items-center gap-1.5">
        <input aria-label={`Name for the saved ${label}`} className={inputCls} maxLength={60} value={savedName}
          placeholder="name this text" onChange={e => setSavedName(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter" && savedName.trim() && text !== "" && !saving) void saveToLibrary(); }} />
        <button type="button" className={btnSmall} disabled={saving || !savedName.trim() || text === ""}
          onClick={() => void saveToLibrary()}>
          <PlusIcon aria-hidden="true" className="size-3.5" />{saving ? "Saving…" : "Save"}</button>
      </div>
      {text === "" && <p className="mt-1 text-[11px] text-slate-400 dark:text-neutral-500">There is nothing in this field to save yet.</p>}
      {libraryError !== "" && <p role="alert" className="mt-1 text-xs text-red-700 dark:text-red-400">{libraryError}</p>}
    </div>}
    {expression && problem !== null && <p role="alert" className="mt-1 text-xs text-red-700 dark:text-red-400">{problem}</p>}
  </div>;
}

/** One input a template may read: the port or path, and what it carried the last time the node ran. */
export interface NodeInputEntry {
  /** The input as written in a template, e.g. `json.title` or `LLM Call.json`; shown as `$name`. */
  name: string;
  /** Display text when it is not simply `$name` — an upstream reference, for instance. */
  label?: string;
  value: string | undefined;
  /** What clicking inserts; defaults to `{{ $name }}`. */
  insert?: string;
  /** The kind of value the input carries, shown as a small badge. */
  type?: PortType;
  /** Fields of a packed object: an entry that folds out under its parent. */
  children?: NodeInputEntry[];
}

/** A titled block of inputs: this node's own ports, or another node's results. */
export interface NodeInputGroup { title?: string; icon?: ReactNode; entries: NodeInputEntry[] }

/** Short enough for a badge in a narrow panel. */
const TYPE_BADGE: Record<PortType, string> = {
  text: "text", markdown: "md", number: "num", boolean: "bool", image: "img", date: "date", json: "json", enum: "enum", array: "array", approval_items: "items",
};

/**
 * The left panel of the popup: what a template on this node can reach — its wired ports, the fields
 * of its packed JSON input, the built-ins, and (as groups below) the results of the nodes that run
 * before it, read as `$('Node')`. Clicking one writes it into the field being edited, so the panel
 * is also the vocabulary of the node.
 */
/** One row of the tree: an insertable name, plus a disclosure when it carries a JSON object. */
function InputRow({ entry, text, onInsert, section }: {
  entry: NodeInputEntry; text: string; onInsert: (token: string) => void; section: string;
}) {
  const [open, setOpen] = useState(true);
  const children = entry.children ?? [];
  const token = entry.insert ?? `{{ $${entry.name} }}`;
  const mention = token.replace(/^\{\{\s*/, "").replace(/\s*\}\}$/, "");
  const mentioned = text.includes(mention);
  const style = entry.type === undefined ? undefined : PORT_TYPE_STYLE[entry.type];
  return <li className="relative">
    <span aria-hidden="true" className="absolute -left-2.5 top-4 h-px w-2.5 bg-slate-200 dark:bg-neutral-800" />
    <div className="flex items-start gap-0.5">
      {children.length > 0
        ? <button type="button" aria-expanded={open} aria-label={`${open ? "Fold away" : "Show"} ${children.length} fields`}
          className="mt-2 grid size-4 shrink-0 cursor-pointer place-items-center rounded text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-600 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
          onClick={() => setOpen(!open)}>
          <ChevronRightIcon aria-hidden="true"
            className={`size-3 transition-transform ${open ? "rotate-90" : ""}`} />
        </button>
        : <span aria-hidden="true" className="w-4 shrink-0" />}
      <button type="button" title={`Insert ${token}`}
        className={`group flex min-w-0 flex-1 cursor-pointer flex-col gap-1 rounded-lg border px-2 py-1.5 text-left transition-colors ${
          mentioned
            ? "border-indigo-200 bg-indigo-50/80 hover:border-indigo-300 hover:bg-indigo-50 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-500/15"
            : "border-slate-200/80 bg-white/70 hover:border-slate-300 hover:bg-white hover:shadow-sm dark:border-neutral-800 dark:bg-neutral-900/40 dark:hover:border-neutral-700 dark:hover:bg-neutral-800/70"}`}
        onClick={() => onInsert(token)}>
        <span className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden="true"
            className={`size-2 shrink-0 rounded-full border-2 ${style?.dot ?? "border-slate-300 dark:border-neutral-600"}`} />
          <code className={`min-w-0 flex-1 truncate font-mono text-xs leading-4 ${
            mentioned ? "text-indigo-600 dark:text-indigo-300" : "text-slate-700 dark:text-neutral-200"}`}>
            {entry.label ?? `$${entry.name}`}</code>
          {style !== undefined && entry.type !== undefined && <span
            className={`shrink-0 rounded px-1 py-px text-[9px] font-medium uppercase tracking-wide ring-1 ring-inset ${style.badge}`}>
            {TYPE_BADGE[entry.type]}</span>}
        </span>
        <span className={`w-full truncate rounded px-1.5 py-0.5 font-mono text-[10px] leading-4 ${
          entry.value === undefined || entry.value === ""
            ? "text-slate-400 italic dark:text-neutral-600"
            : "bg-slate-100/80 text-slate-500 dark:bg-neutral-800/60 dark:text-neutral-400"}`}>
          {entry.value === undefined || entry.value === "" ? "no value" : clip(entry.value, VALUE_LIMIT)}</span>
      </button>
    </div>
    {open && children.length > 0 && <ul aria-label={`${section} fields`}
      className="relative mt-0.5 ml-4 space-y-0.5 border-l border-slate-200 pl-2.5 dark:border-neutral-800">
      {children.map(child => <InputRow key={child.name} entry={child} text={text} onInsert={onInsert} section={section} />)}
    </ul>}
  </li>;
}

export function NodeInputs({ groups, text, onInsert }: {
  groups: NodeInputGroup[]; text: string; onInsert: (token: string) => void;
}) {
  const total = groups.reduce((sum, group) => sum + group.entries.length, 0);
  const titled = groups.flatMap(group => (group.title === undefined ? [] : [group.title]));
  // Every group starts folded; expanding is deliberate so a long flow's later nodes stay visible.
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set(titled));
  const allClosed = titled.length > 0 && titled.every(title => closed.has(title));
  const toggle = (title: string) => setClosed(prev => {
    const next = new Set(prev);
    if (next.has(title)) next.delete(title); else next.add(title);
    return next;
  });
  return <section>
    <p className="flex items-center justify-between gap-2">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500">Available inputs</span>
      <span className="flex items-center gap-1">
        {titled.length > 1 && <button type="button"
          className="cursor-pointer rounded px-1 py-px text-[10px] font-medium uppercase tracking-wide text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-600 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-300"
          title={allClosed ? "Expand every group" : "Collapse every group"}
          onClick={() => setClosed(allClosed ? new Set() : new Set(titled))}>
          {allClosed ? "Expand" : "Collapse"}</button>}
        <span className="rounded-full bg-slate-200/70 px-1.5 py-px text-[10px] font-medium tabular-nums text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">
          {total}</span>
      </span>
    </p>
    {groups.map((group, index) => {
      const open = group.title === undefined || !closed.has(group.title);
      return <div key={group.title ?? index} className="mt-1">
        {group.title !== undefined && <button type="button" aria-expanded={open} title={group.title}
          className="mt-1.5 flex w-full cursor-pointer items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-100/80 px-1.5 py-1.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-100 dark:border-neutral-700/80 dark:bg-neutral-800/70 dark:hover:border-neutral-600 dark:hover:bg-neutral-800"
          onClick={() => toggle(group.title!)}>
          <ChevronRightIcon aria-hidden="true"
            className={`size-3.5 shrink-0 text-slate-400 transition-transform dark:text-neutral-500 ${open ? "rotate-90" : ""}`} />
          {group.icon !== undefined && <span className="grid size-6 shrink-0 place-items-center rounded-md bg-white text-slate-500 ring-1 ring-slate-200 dark:bg-neutral-900 dark:text-neutral-400 dark:ring-neutral-700">
            {group.icon}</span>}
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-700 dark:text-neutral-200">{group.title}</span>
          <span className="rounded-full bg-slate-200/70 px-1.5 py-px text-[10px] tabular-nums text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">
            {group.entries.length}</span>
        </button>}
        {open && <ul className="relative mt-1 ml-[10px] space-y-0.5 border-l border-slate-200 pl-2.5 dark:border-neutral-800">
          {group.entries.map(entry => <InputRow key={entry.name} entry={entry} text={text} onInsert={onInsert}
            section={group.title ?? "Input"} />)}
        </ul>}
      </div>;
    })}
    <p className="mt-2 border-t border-slate-200/80 pt-2 text-[11px] leading-4 text-slate-400 dark:border-neutral-800 dark:text-neutral-500">
      Click to insert at the cursor. <code className="font-mono">$json</code> is the previous step output;
      <code className="font-mono">$('Node')</code> reads any earlier node's result.</p>
  </section>;
}

/**
 * The right panel: the same fields with real values in them, read-only — what the node will send,
 * not a control to edit. Before the node has ever run there are no values, so the text is shown as
 * written.
 */
export function NodePreview({ fields, scope, runLabel }: {
  fields: { label: string; value: DynamicText | undefined }[];
  scope: Record<string, string> | undefined;
  runLabel: string | undefined;
}) {
  const written = fields.filter(field => fieldText(field.value) !== "");
  // Rendered prompts are usually Markdown (headings, lists, emphasis), so the panel shows them as
  // such — the switch beside it flips back to the exact text the node will send.
  const [markdown, setMarkdown] = useState(true);
  return <section>
    <p className="flex items-baseline justify-between gap-2">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500">Rendered</span>
      <span className="flex items-center gap-1">
        <button type="button" role="switch" aria-checked={markdown} title={markdown ? "Showing Markdown — turn off for the exact text" : "Showing the exact text — turn on to render Markdown"}
          className={`cursor-pointer rounded px-1 py-px text-[10px] font-medium uppercase tracking-wide transition-colors ${
            markdown
              ? "text-indigo-600 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
              : "text-slate-400 hover:bg-slate-200/60 hover:text-slate-600 dark:text-neutral-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-300"}`}
          onClick={() => setMarkdown(on => !on)}>Markdown</button>
        {runLabel !== undefined && <span className="rounded-full bg-emerald-50 px-1.5 py-px text-[10px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/25">
          {runLabel}</span>}
      </span>
    </p>
    {written.length === 0
      ? <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">Nothing written yet.</p>
      : <div className="mt-2 space-y-3">
        {written.map(field => {
          const result = scope === undefined ? undefined : previewTemplate(field.value, scope);
          return <div key={field.label} className="rounded-lg bg-white/60 p-2 ring-1 ring-inset ring-slate-200/70 dark:bg-neutral-950/40 dark:ring-neutral-800">
            <p className="text-[11px] font-medium text-slate-500 dark:text-neutral-400">{field.label}</p>
            {result !== undefined && result.ok === false
              ? <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{result.error}</p>
              : <div className={`mt-1 ${scope === undefined ? "text-slate-400 dark:text-neutral-500" : "text-slate-700 dark:text-neutral-200"}`}>
                {markdown && scope !== undefined
                  ? <Markdown text={clip(result?.ok === true ? result.text : fieldText(field.value), PREVIEW_LIMIT)} />
                  : <p className="whitespace-pre-wrap font-mono text-xs leading-5">
                    {clip(result?.ok === true ? result.text : fieldText(field.value), PREVIEW_LIMIT)}</p>}
              </div>}
          </div>;
        })}
      </div>}
    {scope === undefined && <p className="mt-2 text-[11px] leading-4 text-slate-400 dark:text-neutral-500">
      Run this node once and its real values appear here.</p>}
  </section>;
}
