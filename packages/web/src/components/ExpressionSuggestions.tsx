import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { NodeInputGroup } from "./DynamicField.js";
import Popover from "./Popover.js";

export const ExpressionInputs = createContext<readonly NodeInputGroup[]>([]);
export interface ExpressionCursor {
  before: string;
  after: string;
  element: HTMLElement;
  coords: () => { left: number; top: number; bottom: number };
  replace: (left: number, right: number, text: string, caret: number) => void;
}

type Option = { label: string; insert: string; detail: string };
const identifier = /^[a-zA-Z_$][\w$]*$/;
const property = (name: string) => identifier.test(name) ? `.${name}` : `[${JSON.stringify(name)}]`;

/** Walk data from the last run, never evaluating the expression being typed. */
function properties(groups: readonly NodeInputGroup[], node: string | undefined, path: string): Option[] {
  const general = groups[0]?.entries.find(entry => entry.name === "json");
  const sources = groups.slice(1).filter(group => node === undefined ? group.previous : group.title === node);
  const entries = sources.flatMap(group => group.entries.find(entry => entry.label === ".json")?.children ?? []);
  const keys = new Map<string, string>();
  let value: unknown;
  if (node !== undefined && !path) keys.set("json", "json");
  if (node !== undefined) path = path.replace(/^\.json(?=\.|\[|$)/, "");
  const parts = [...path.matchAll(/\.([\w$]+)|\[("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\d+)\]/g)]
    .map(match => match[1] ?? unquote(match[2]!));
  if (parts.length === 0) {
    for (const entry of entries) if (entry.label) keys.set(entry.label, entry.type ?? "field");
  }
  if (node === undefined && general?.value) {
    try { value = JSON.parse(general.value); } catch { /* fall back to declared ports */ }
  }
  if (value === undefined && parts.length) {
    const entry = entries.find(e => e.label === parts[0]);
    if (entry?.value && (entry.type === "json" || entry.type === "array")) {
      value = JSON.parse(entry.value);
      parts.shift();
    }
  }
  for (const part of parts) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, part)) return [];
    value = (value as Record<string, unknown>)[part];
  }
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) {
      const child = (value as Record<string, unknown>)[key];
      if (!keys.has(key)) keys.set(key, Array.isArray(child) ? "array" : child === null ? "null" : typeof child);
    }
  }
  return [...keys].map(([label, detail]) => ({
    label, detail, insert: Array.isArray(value) ? `[${label}]` : property(label),
  }));
}

function unquote(value: string): string {
  return value.startsWith("'") ? value.slice(1, -1).replace(/\\(.)/g, "$1") : String(JSON.parse(value));
}

function suggestions(cursor: ExpressionCursor, groups: readonly NodeInputGroup[], manual: boolean) {
  const { before, after } = cursor;
  const open = before.lastIndexOf("{{");
  const inside = open > before.lastIndexOf("}}");
  const code = inside ? before.slice(open + 2) : before;
  const path = /(\$json|\$\(\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*\))((?:\.[\w$]+|\[(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\d+)\])*)(?:\.([\w$]*)|\[(['"]?)([^'"\]\n]*))$/.exec(code);
  const lookup = /\$\(\s*(?:"([^"\n]*)|'([^'\n]*)|([^'"\n)]*))$/.exec(code);
  const root = /\$[\w$]*$/.exec(code);
  if (!inside && !manual && !root && !lookup && !path) return;
  let left = 0, right = 0, query = "";
  let options: Option[];
  if (path) {
    const quoted = path[2];
    const node = quoted ? unquote(quoted) : undefined;
    options = properties(groups, node, path[3]!);
    const bracket = path[5] !== undefined;
    query = path[4] ?? path[6]!;
    left = query.length + 1 + (path[5]?.length ?? 0);
    right = bracket ? (/^[^'"\]\n}]*['"]?\]/.exec(after)?.[0].length ?? 0) : /^[\w$]*/.exec(after)![0].length;
    if (bracket) options = options.map(item => ({
      ...item, insert: item.insert.startsWith("[") ? item.insert : `[${JSON.stringify(item.label)}]`,
    }));
    if (!inside) {
      const base = path[0].slice(0, -left);
      options = options.map(item => ({ ...item, insert: base + item.insert }));
      left = path[0].length;
    }
  } else {
    if (!lookup && !root && !manual && code.trim()) return;
    const nodes = groups.slice(1).flatMap(({ title }) => {
      if (!title) return [];
      const ref = `$(${JSON.stringify(title)})`;
      return [{ label: title, insert: ref + ".json", detail: "node" }];
    });
    if (lookup) {
      query = lookup[1] ?? lookup[2] ?? lookup[3]!;
      left = lookup[0].length;
      right = /^(?:[^'"\n)}]*['"]\s*)?\)/.exec(after)?.[0].length ?? 0;
      options = after.slice(right).startsWith(".") ? nodes.map(n => ({ ...n, insert: n.insert.slice(0, -5) })) : nodes;
    } else {
      query = root?.[0].slice(1) ?? "";
      left = root?.[0].length ?? 0;
      right = root ? /^[\w$]*/.exec(after)![0].length : 0;
      options = [...(groups[0]?.entries ?? []).map(({ name, type }) =>
        ({ label: `$${name}`, insert: `$${name}`, detail: type ?? "variable" })), ...nodes];
    }
  }
  const needle = query.toLowerCase();
  const matches = options.filter(item => item.label.toLowerCase().includes(needle)).slice(0, 100);
  if (!matches.length) return;
  const prefix = !inside ? "{{ " : before.slice(0, before.length - left).endsWith("{{") ? " " : "";
  const rest = after.slice(right);
  const needsClose = !rest.split("{{", 1)[0]!.includes("}}");
  const suffix = !inside || (needsClose && !/^\s*[.()[\]+*/?:-]/.test(rest)) ? " }}" : "";
  return { options: matches, accept(item: Option) {
    const text = prefix + item.insert;
    cursor.replace(left, right, text + suffix, text.length);
  } };
}

/** The highlight layer already mirrors line wrapping, padding and scroll of the native control. */
function caretRect(input: HTMLInputElement | HTMLTextAreaElement, offset: number) {
  const layer = input.nextElementSibling;
  if (layer?.classList.contains("code-highlight")) {
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const size = node.textContent?.length ?? 0;
      if (offset > size) { offset -= size; continue; }
      const range = document.createRange();
      range.setStart(node, offset);
      range.collapse(true);
      const rect = range.getBoundingClientRect();
      if (rect.height) return rect;
    }
  }
  return input.getBoundingClientRect();
}

export function useExpressionSuggestions(enabled: boolean, onChange: (text: string) => void) {
  const groups = useContext(ExpressionInputs);
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const rich = useRef<(() => ExpressionCursor | undefined) | null>(null);
  const frame = useRef(0);
  const id = useId();
  const [index, setIndex] = useState(0);
  const [menu, setMenu] = useState<(NonNullable<ReturnType<typeof suggestions>> & {
    element: HTMLElement; left: number; top: number; bottom: number;
  })>();
  function close() {
    cancelAnimationFrame(frame.current);
    setMenu(undefined);
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  useLayoutEffect(() => {
    if (!menu) return;
    const element = menu.element;
    element.setAttribute("aria-controls", id);
    element.setAttribute("aria-autocomplete", "list");
    element.setAttribute("aria-activedescendant", `${id}-${index}`);
    document.getElementById(`${id}-${index}`)?.scrollIntoView({ block: "nearest" });
    return () => {
      for (const key of ["aria-controls", "aria-autocomplete", "aria-activedescendant"]) element.removeAttribute(key);
    };
  }, [menu, index, id]);

  function read(): ExpressionCursor | undefined {
    const el = document.activeElement;
    if (!anchor.current?.contains(el)) return;
    if (el instanceof HTMLElement && el.isContentEditable) return rich.current?.();
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || !el.nextElementSibling?.classList.contains("code-highlight")) return;
    const pos = el.selectionStart;
    if (pos === null || pos !== el.selectionEnd) return;
    return {
      before: el.value.slice(0, pos), after: el.value.slice(pos), element: el,
      coords: () => caretRect(el, pos),
      replace(left, right, text, caret) {
        if (el.maxLength >= 0 && el.value.length + text.length - left - right > el.maxLength) return;
        el.setRangeText(text, pos - left, pos + right, "end");
        el.setSelectionRange(pos - left + caret, pos - left + caret);
        onChange(el.value);
      },
    };
  }
  function update(manual = false) {
    close();
    if (!enabled || !groups.length) return;
    frame.current = requestAnimationFrame(() => {
      const cursor = read();
      if (!cursor) return;
      let result;
      try { result = suggestions(cursor, groups, manual); }
      catch { return; } // Incomplete quoted paths or a non-JSON preview.
      if (!result) return;
      const { left, top, bottom } = cursor.coords();
      setIndex(0);
      setMenu({ ...result, element: cursor.element, left, top, bottom });
    });
  }
  function accept(item: Option) {
    close();
    menu?.accept(item);
  }
  function keyDown(e: KeyboardEvent) {
    if (!enabled || e.nativeEvent.isComposing) return;
    if (e.ctrlKey && e.code === "Space") { e.preventDefault(); update(true); return; }
    if (!menu || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const length = menu.options.length;
    if (e.key === "ArrowDown") setIndex((index + 1) % length);
    else if (e.key === "ArrowUp") setIndex((index + length - 1) % length);
    else if (e.key === "Tab" || e.key === "Enter") accept(menu.options[index]!);
    else if (e.key === "Escape") close();
    else { close(); return; }
    e.preventDefault();
    e.stopPropagation();
  }
  const above = menu && window.innerHeight - menu.bottom < 230 && menu.top > window.innerHeight - menu.bottom;
  return {
    rich,
    props: {
      ref: anchor, onKeyDownCapture: keyDown, onBlurCapture: close, onPointerDownCapture: close,
      onInput: (e: React.FormEvent) => { if (!(e.nativeEvent as InputEvent).isComposing) update(); },
      onCompositionEnd: () => update(),
    },
    popup: menu && <Popover open position={{
      left: Math.max(8, Math.min(menu.left, window.innerWidth - 320)),
      ...(above ? { bottom: window.innerHeight - menu.top + 5 } : { top: menu.bottom + 5 }),
      maxHeight: Math.min(220, (above ? menu.top : window.innerHeight - menu.bottom) - 12),
    }} anchorRef={anchor} panelRef={panel} onClose={close}
      className="w-[min(19.5rem,calc(100vw-1rem))] overscroll-contain !rounded-lg !p-1 !animate-none">
      <div role="listbox" aria-label="Expression suggestions" id={id} onMouseDown={e => e.preventDefault()}>
        {menu.options.map((item, i) => <div key={i} id={`${id}-${i}`} role="option" aria-selected={index === i}
          className="flex cursor-pointer items-center justify-between gap-3 rounded-md px-2 py-1.5 text-xs text-slate-800 hover:bg-slate-100 aria-selected:bg-indigo-50 aria-selected:text-indigo-700 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:aria-selected:bg-indigo-500/20 dark:aria-selected:text-indigo-200"
          onClick={() => accept(item)}>
          <code className="truncate" title={item.insert}>{item.label}</code>
          <span className="text-[11px] text-slate-500 dark:text-neutral-400">{item.detail}</span>
        </div>)}
      </div>
    </Popover>,
  };
}
