import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { autoUpdate, computePosition, flip, hide, offset, shift, size } from "@floating-ui/dom";
import { CheckIcon, ChevronDownIcon, SearchIcon, XIcon } from "./icons.js";
import { inputCls } from "./ui.js";

export interface SelectOption {
  value: string;
  label: string;
  /** Secondary line shown under the label in the trigger and menu. */
  caption?: string | undefined;
  disabled?: boolean | undefined;
  leading?: ReactNode;
}

/** Single choice with a searchable listbox, including inside scrolling node modals. */
export function Select({
  value, options, onChange, label, title, placeholder = "Select…", disabled = false,
  className, buttonClassName, menuClassName,
}: {
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  label: string;
  title?: string | undefined;
  placeholder?: string | undefined;
  disabled?: boolean | undefined;
  className?: string | undefined;
  buttonClassName?: string | undefined;
  menuClassName?: string | undefined;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [query, setQuery] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string>();
  const open = query !== null && !disabled;
  useLayoutEffect(() => { if (disabled) setQuery(null); }, [disabled]);
  const current = options.find(o => o.value === value);
  const needle = query?.trim().toLowerCase();
  const matches = needle ? options.filter(o => o.label.toLowerCase().includes(needle)) : options;
  const enabled = open ? matches.filter(o => !o.disabled) : [];
  const active = enabled.find(o => o.value === cursor) ?? enabled[0];
  const activeId = active && `${listId}-${matches.indexOf(active)}`;

  function show(text = "") {
    setQuery(text);
    setCursor(text ? undefined : value);
  }

  function close() {
    setQuery(null);
    trigger.current?.focus({ preventScroll: true });
  }

  function choose(option: SelectOption) {
    if (option.disabled || trigger.current?.matches(":disabled")) return;
    close();
    if (value !== option.value) onChange(option.value);
  }

  useLayoutEffect(() => {
    if (!open) return;
    const button = trigger.current!;
    const popup = menu.current!;
    // Portaling avoids overflow clipping. Keep the list anchored during scroll and resize.
    const stop = autoUpdate(button, popup, () => {
      void computePosition(button, popup, {
        strategy: "fixed", placement: "bottom-start",
        middleware: [
          offset(5), flip({ padding: 8 }), shift({ padding: 8 }),
          size({ padding: 8, apply({ availableHeight, availableWidth, rects }) {
            popup.style.width = `${Math.min(availableWidth, Math.max(216, rects.reference.width))}px`;
            popup.style.maxHeight = `${Math.max(0, Math.min(320, availableHeight))}px`;
          } }),
          hide(),
        ],
      }).then(({ x, y, placement, middlewareData }) => {
        if (menu.current !== popup) return;
        if (middlewareData.hide?.referenceHidden) return setQuery(null);
        Object.assign(popup.style, {
          left: `${x}px`, top: `${y}px`,
          transformOrigin: placement.startsWith("top") ? "top left" : "bottom left",
        });
        if (popup.style.visibility !== "visible") {
          popup.style.visibility = "visible";
          search.current?.focus({ preventScroll: true });
        }
      });
    });
    function dismiss(e: Event) {
      const target = e.target as Node;
      if (!button.contains(target) && !popup.contains(target)) setQuery(null);
    }
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss, true);
    return () => {
      stop();
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss, true);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId, query]);

  function navigate(e: KeyboardEvent<HTMLInputElement>) {
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Tab") return close();
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (active) choose(active);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!active) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setCursor(enabled[(enabled.indexOf(active) + step + enabled.length) % enabled.length]?.value);
    } else if (!query && (e.key === "Home" || e.key === "End")) {
      e.preventDefault();
      setCursor(enabled.at(e.key === "Home" ? 0 : -1)?.value);
    }
  }

  return <span className={`block min-w-0 ${className ?? ""}`}>
    <button ref={trigger} type="button" disabled={disabled} title={title ?? current?.label}
      aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined} aria-label={label}
      onClick={() => open ? close() : show()}
      onKeyDown={e => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          show();
          if (e.key === "ArrowUp") setCursor(options.filter(o => !o.disabled).at(-1)?.value);
        } else if (e.key.length === 1 && e.key !== " " && !e.altKey && !e.ctrlKey && !e.metaKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          show(e.key);
        }
      }}
      className={`${buttonClassName ?? inputCls} group flex cursor-pointer items-center gap-2 text-left enabled:hover:border-slate-400 aria-expanded:border-indigo-500 aria-expanded:bg-white aria-expanded:ring-2 aria-expanded:ring-indigo-500/15 disabled:cursor-default dark:enabled:hover:border-neutral-600 dark:aria-expanded:border-indigo-400 dark:aria-expanded:bg-neutral-950/70 dark:aria-expanded:ring-indigo-400/20`}>
      {current?.leading}
      <span className="flex min-w-0 flex-1 flex-col justify-center">
        <span className={`truncate ${current?.caption !== undefined ? "text-[13px] font-medium leading-4 text-slate-900 dark:text-neutral-100" : ""}`}>
          {current?.label ?? placeholder}</span>
        {current?.caption !== undefined && <span className="truncate text-[11px] leading-3.5 text-slate-500 dark:text-neutral-400">
          {current.caption}</span>}
      </span>
      <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0 text-slate-400 transition-transform duration-150 group-aria-expanded:rotate-180 group-aria-expanded:text-indigo-500 dark:text-neutral-500 dark:group-aria-expanded:text-indigo-300" />
    </button>
    {open && createPortal(
      <div ref={menu} style={{ visibility: "hidden" }}
        className={`fixed left-0 top-0 z-[70] flex max-h-80 flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white text-sm text-slate-800 shadow-xl shadow-slate-900/10 animate-[popover-in_160ms_ease-out] motion-reduce:animate-none dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:shadow-black/50 ${menuClassName ?? ""}`}>
        <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-3 dark:border-neutral-800">
          <SearchIcon aria-hidden="true" className="size-4 shrink-0 text-slate-400 dark:text-neutral-500" />
          <input ref={search} role="combobox" aria-label={`Search ${label}`} aria-expanded="true" aria-autocomplete="list"
            aria-controls={listId} aria-activedescendant={activeId} autoComplete="off" spellCheck={false}
            className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400 dark:placeholder:text-neutral-500"
            placeholder="Search…" value={query} onChange={e => show(e.target.value)} onKeyDown={navigate} />
          {query && <button type="button" aria-label="Clear search" tabIndex={-1}
            className="-mr-1 grid size-6 cursor-pointer place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-300"
            onMouseDown={e => e.preventDefault()} onClick={() => { show(); search.current?.focus(); }}>
            <XIcon className="size-3.5" />
          </button>}
        </div>
        <ul role="listbox" id={listId} aria-label={label} className="min-h-0 overflow-y-auto overscroll-contain p-1.5">
          {matches.map((option, index) => {
            const selected = option === current;
            return <li key={`${option.value}-${index}`} id={`${listId}-${index}`} role="option" aria-selected={selected} aria-disabled={option.disabled}
              onMouseDown={e => e.preventDefault()} onPointerMove={e => {
                if (e.pointerType === "mouse" && !option.disabled && option !== active) setCursor(option.value);
              }}
              onClick={() => choose(option)}
              className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 transition-colors aria-disabled:cursor-default aria-disabled:opacity-45 ${
                option === active ? "bg-indigo-50/80 dark:bg-indigo-500/10" : ""
              } ${selected ? "font-medium text-indigo-700 dark:text-indigo-300" : "text-slate-700 dark:text-neutral-200"}`}>
              {option.leading}
              <span className="min-w-0 flex-1">
                <span className="block break-words">{option.label}</span>
                {option.caption !== undefined && <span className="mt-0.5 block break-words text-[11px] font-normal leading-4 text-slate-500 dark:text-neutral-400">
                  {option.caption}</span>}
              </span>
              {selected && <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-indigo-600 dark:text-indigo-300" />}
            </li>;
          })}
        </ul>
        {!matches.length && <p role="status" className="px-3 pb-4 pt-2 text-center text-xs text-slate-500 dark:text-neutral-400">
          {needle ? "No results found" : "No options available"}
        </p>}
      </div>, document.body)}
  </span>;
}
