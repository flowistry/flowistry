import { useId, useLayoutEffect, useRef, useState } from "react";
import { autoUpdate, computePosition, flip, hide, offset, shift, size } from "@floating-ui/dom";
import {
  BracketsYellow, CLang, CodeBlue, CodeOrange, Cplus, Csharp, Database, Gear, Go, Graphql,
  Java, Js, Kotlin, Lua, Markdown, PHP, Patch, Perl, PostCSS, Python, R, Reactjs, Reactts,
  Ruby, Rust, Sass, Shell, Swift, Text, TypeScript, VisualStudio, XML, Yaml,
} from "@react-symbols/icons/files";
import { codeLanguage, detectCodeLanguage, highlightCodeTokens } from "./codeHighlight.js";
import { CheckIcon, ChevronDownIcon, SearchIcon, XIcon } from "./icons.js";

const languages = [
  ["plaintext", "Plain text", Text],
  ["arduino", "Arduino", CodeBlue],
  ["bash", "Bash", Shell],
  ["c", "C", CLang],
  ["csharp", "C#", Csharp],
  ["cpp", "C++", Cplus],
  ["css", "CSS", PostCSS],
  ["diff", "Diff", Patch],
  ["go", "Go", Go],
  ["graphql", "GraphQL", Graphql],
  ["html", "HTML", CodeOrange],
  ["ini", "INI", Gear],
  ["java", "Java", Java],
  ["javascript", "JavaScript", Js],
  ["json", "JSON", BracketsYellow],
  ["jsx", "JSX", Reactjs],
  ["kotlin", "Kotlin", Kotlin],
  ["less", "Less", PostCSS],
  ["lua", "Lua", Lua],
  ["makefile", "Makefile", Gear],
  ["markdown", "Markdown", Markdown],
  ["objectivec", "Objective-C", CLang],
  ["perl", "Perl", Perl],
  ["php", "PHP", PHP],
  ["php-template", "PHP template", PHP],
  ["python", "Python", Python],
  ["python-repl", "Python REPL", Python],
  ["r", "R", R],
  ["ruby", "Ruby", Ruby],
  ["rust", "Rust", Rust],
  ["scss", "SCSS", Sass],
  ["shell", "Shell session", Shell],
  ["sql", "SQL", Database],
  ["swift", "Swift", Swift],
  ["tsx", "TSX", Reactts],
  ["typescript", "TypeScript", TypeScript],
  ["vbnet", "Visual Basic", VisualStudio],
  ["wasm", "WebAssembly", CodeBlue],
  ["xml", "XML", XML],
  ["yaml", "YAML", Yaml],
] as const;

const aliases = new Map([
  ["c++", "cpp"], ["c#", "csharp"], ["objective-c", "objectivec"],
  ["python3", "python"], ["py3", "python"], ["htm", "html"], ["node", "javascript"],
]);

function initialLanguage(tag: string, code: string) {
  if (!tag) return detectCodeLanguage(code);
  const name = tag.toLowerCase();
  if (languages.some(([id]) => id === name)) return name;
  const mapped = aliases.get(name) ?? codeLanguage(`snippet.${name}`);
  return languages.some(([id]) => id === mapped) ? mapped : "plaintext";
}

function LanguagePicker({ language, onChange }: { language: string; onChange: (language: string) => void }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [, label, Icon] = languages.find(([id]) => id === language) ?? languages[0];
  const term = query.trim().toLowerCase();
  const match = aliases.get(term) ?? codeLanguage(`snippet.${term}`);
  const preferred = !term ? language : match !== "plaintext" ? match : term;
  const results = languages.filter(([key, name]) =>
    key === preferred || key.includes(term) || name.toLowerCase().includes(term))
    .sort(([a], [b]) => Number(b === preferred) - Number(a === preferred));

  // The native popover escapes scrolling containers; track its trigger as the dialog moves.
  useLayoutEffect(() => {
    if (!open) return;
    const anchor = trigger.current!;
    const popup = panel.current!;
    return autoUpdate(anchor, popup, () => {
      void computePosition(anchor, popup, {
        placement: "bottom-start", strategy: "fixed",
        middleware: [
          offset(6), flip({ padding: 8 }), shift({ padding: 8 }),
          size({ padding: 8, apply: ({ availableHeight }) => {
            popup.style.maxHeight = `${Math.max(0, availableHeight)}px`;
          } }),
          hide(),
        ],
      }).then(({ x, y, middlewareData }) => {
        if (!popup.matches(":popover-open")) return;
        if (middlewareData.hide?.referenceHidden) return popup.hidePopover();
        Object.assign(popup.style, { left: `${x}px`, top: `${y}px` });
        if (popup.style.visibility !== "visible") {
          popup.style.visibility = "visible";
          search.current?.focus({ preventScroll: true });
        }
      });
    });
  }, [open]);

  function filter(value: string) {
    setQuery(value);
    setActive(0);
    if (list.current) list.current.scrollTop = 0;
  }
  function close() {
    panel.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }
  function select(key: string) {
    onChange(key);
    close();
  }
  return <>
    <button type="button" ref={trigger} popoverTarget={id} aria-expanded={open} aria-haspopup="dialog"
      aria-label={`Syntax highlighting language: ${label}`}
      className="my-1 flex min-h-7 cursor-pointer items-center gap-2 rounded-md px-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-indigo-500 aria-expanded:bg-white aria-expanded:shadow-sm dark:text-neutral-200 dark:hover:bg-neutral-700 dark:aria-expanded:bg-neutral-700">
      <Icon className="size-4" aria-hidden="true" />
      {label}
      <ChevronDownIcon className={`size-3.5 text-slate-500 dark:text-neutral-400 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
    </button>
    <div id={id} ref={panel} popover="auto" role="dialog" aria-label="Choose syntax highlighting language"
      onToggle={event => {
        const visible = event.newState === "open";
        setOpen(visible);
        if (!visible) {
          event.currentTarget.style.visibility = "hidden";
          filter("");
        }
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          event.stopPropagation();
          event.preventDefault();
          close();
        } else if (event.key === "Tab") {
          close();
        } else if (event.key === "Enter") {
          event.preventDefault();
          if (results[active]) select(results[active][0]);
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          if (!results.length) return;
          const next = (active + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
          setActive(next);
          list.current?.children[next]?.scrollIntoView({ block: "nearest" });
        }
      }}
      className="invisible fixed inset-auto m-0 w-64 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-slate-200 bg-white p-0 text-sm text-slate-800 shadow-xl dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:shadow-black/40">
      {open && <div className="flex max-h-[inherit] flex-col">
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-slate-200 px-3 text-slate-500 focus-within:border-indigo-400 dark:border-neutral-700 dark:text-neutral-400 dark:focus-within:border-indigo-400">
          <SearchIcon className="size-4 shrink-0" aria-hidden="true" />
          <input ref={search} role="combobox" aria-label="Search languages" aria-expanded="true" aria-autocomplete="list"
            aria-controls={`${id}-list`} aria-activedescendant={results[active] ? `${id}-${results[active][0]}` : undefined}
            autoComplete="off" spellCheck={false} value={query} onChange={e => filter(e.target.value)}
            placeholder="Search languages…" className="min-w-0 flex-1 bg-transparent text-slate-900 outline-none placeholder:text-slate-500 dark:text-white dark:placeholder:text-neutral-400" />
          {query && <button type="button" tabIndex={-1} aria-label="Clear search" onClick={() => { filter(""); search.current?.focus(); }}
            className="cursor-pointer rounded p-1 hover:bg-slate-100 dark:hover:bg-neutral-800"><XIcon className="size-3.5" /></button>}
        </div>
        <div role="listbox" aria-label="Languages" id={`${id}-list`} ref={list}
          className="max-h-64 min-h-0 overflow-y-auto overscroll-contain p-1 [scrollbar-width:thin]">
          {results.map(([key, name, LanguageIcon], index) => <div key={key} id={`${id}-${key}`} role="option"
            aria-selected={language === key} onMouseMove={() => setActive(index)} onMouseDown={e => e.preventDefault()}
            onClick={() => select(key)}
            className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 ${
              index === active ? "bg-slate-100 dark:bg-neutral-800" : ""
            } ${language === key ? "font-medium text-indigo-700 dark:text-indigo-300" : ""}`}>
            <LanguageIcon className="size-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">{name}</span>
            {language === key && <CheckIcon className="size-4" aria-hidden="true" />}
          </div>)}
        </div>
        {!results.length && <p role="status" className="px-3 pb-4 pt-2 text-center text-sm text-slate-500 dark:text-neutral-400">No languages found</p>}
      </div>}
    </div>
  </>;
}

export default function MarkdownCodeBlock({ code, tag }: { code: string; tag: string }) {
  const [language, setLanguage] = useState(() => initialLanguage(tag, code));
  return <div className="markdown-code overflow-hidden rounded-lg border border-slate-200 dark:border-neutral-800">
    <div className="flex border-b border-slate-200 bg-slate-100 px-1.5 dark:border-neutral-800 dark:bg-neutral-800/60">
      <LanguagePicker language={language} onChange={setLanguage} />
    </div>
    <pre className="code-highlight"><code>{highlightCodeTokens(code, language).map((token, i) =>
      token.className ? <span key={i} className={token.className}>{token.text}</span> : token.text
    )}</code></pre>
  </div>;
}
