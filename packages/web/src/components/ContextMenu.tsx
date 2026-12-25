import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import { ChevronRightIcon, SearchIcon } from "./icons.js";

export interface ContextMenuItem {
  label: string;
  icon?: LucideIcon;
  danger?: boolean;
  /** Shows a tick at the right — for menus that toggle a set on and off. */
  checked?: boolean;
  /** A short second line, for menus whose entries need explaining. */
  description?: string;
  /** Extra text matched by a search box without being displayed. */
  keywords?: string;
  onClick?: () => void;
  submenu?: ContextMenuItem[];
  /** Side effects; menu rendering uses this to initialise a searchable submenu. */
  search?: MenuSearch;
}

/** Search box shown above a menu's entries; matching entries replace the normal list. */
export interface MenuSearch {
  placeholder: string;
  items: ContextMenuItem[];
}

const width = 204;
/** Wide enough for the longest entry instead of truncating node names. */
function menuWidth(items: ContextMenuItem[], search?: MenuSearch): number {
  const candidates = search ? [...items, ...search.items] : items;
  const described = candidates.some(item => item.description !== undefined);
  const longest = Math.max(0, ...candidates.map(item =>
    item.label.length * 7.4 + (item.icon ? 24 : 0) + (item.submenu ? 18 : 0)));
  return Math.min(360, Math.max(described ? 288 : width, Math.ceil(longest) + 32, search ? 252 : 0));
}
function position(x: number, y: number, count: number, panelWidth = width): CSSProperties {
  const top = Math.max(8, Math.min(y, window.innerHeight - count * 34 - 18));
  return { position: "fixed", left: Math.max(8, Math.min(x, window.innerWidth - panelWidth - 8)),
    top, width: panelWidth, maxHeight: window.innerHeight - top - 8 };
}

/** A panel at any depth. Only the hovered (or keyboard-opened) branch is mounted. */
export function MenuPanel({ items, label, onClose, onBack, style, focusFirst = false, search, originClassName = "origin-top-left" }: {
  items: ContextMenuItem[]; label: string; onClose: () => void; onBack?: () => void;
  style?: CSSProperties; focusFirst?: boolean; search?: MenuSearch | undefined; originClassName?: string | undefined;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [child, setChild] = useState<{ item: ContextMenuItem; opener: HTMLButtonElement; style: CSSProperties; focus: boolean } | null>(null);
  const needle = query.trim().toLowerCase();
  const tokens = needle === "" ? [] : needle.split(/\s+/);
  const visibleItems = search && tokens.length > 0
    ? search.items.filter(item => {
      const text = `${item.label} ${item.description ?? ""} ${item.keywords ?? ""}`.toLowerCase();
      return tokens.every(token => text.includes(token));
    })
    : items;
  const hasSearch = search !== undefined;
  useEffect(() => {
    if (focusFirst) panel.current?.querySelector<HTMLElement>(hasSearch ? "input" : "button")?.focus();
  }, [focusFirst, hasSearch]);
  function reveal(item: ContextMenuItem, opener: HTMLButtonElement, focus: boolean) {
    if (!item.submenu) { setChild(null); return; }
    const rect = panel.current!.getBoundingClientRect();
    // Leave room for an entry's second line and for the longest node name.
    const childWidth = menuWidth(item.submenu, item.search);
    const x = rect.right + childWidth <= window.innerWidth - 8 ? rect.right - 1 : rect.left - childWidth + 1;
    setChild({ item, opener, focus, style: position(x, opener.getBoundingClientRect().top - 4, item.submenu.length, childWidth) });
  }
  return <div ref={panel} role="menu" aria-label={label} style={style}
    className={`z-50 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-xl animate-[popover-in_160ms_ease-out] motion-reduce:animate-none dark:border-neutral-700 dark:bg-neutral-900 ${originClassName}`}
    onKeyDown={e => {
      if (e.key === "Escape" || (e.key === "ArrowLeft" && onBack)) {
        e.preventDefault(); e.stopPropagation(); (onBack ?? onClose)();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); e.stopPropagation();
        const rows = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>(":scope > button"));
        const index = rows.indexOf(document.activeElement as HTMLButtonElement);
        if (index === -1) {
          rows[e.key === "ArrowDown" ? 0 : rows.length - 1]?.focus();
        } else if (e.key === "ArrowUp" && index === 0 && search) {
          searchInput.current?.focus();
        } else {
          rows[(index + rows.length + (e.key === "ArrowDown" ? 1 : -1)) % rows.length]?.focus();
        }
      }
    }}>
    {search && <div className="px-1 pb-1 pt-1">
      <div className="relative">
        <SearchIcon aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400 dark:text-neutral-500" />
        <input ref={searchInput} type="search" autoFocus aria-label={search.placeholder} placeholder={search.placeholder}
          value={query}
          onChange={e => { setQuery(e.target.value); setChild(null); }}
          onKeyDown={e => {
            if (e.key === "Escape") {
              e.preventDefault(); e.stopPropagation();
              if (query !== "") { setQuery(""); setChild(null); }
              else (onBack ?? onClose)();
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault(); e.stopPropagation();
              const rows = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>(":scope > button") ?? []);
              rows[e.key === "ArrowDown" ? 0 : rows.length - 1]?.focus();
            }
          }}
          className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 pl-8 pr-2 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-neutral-700 dark:bg-neutral-950/60 dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:focus:ring-indigo-500/20" />
      </div>
    </div>}
    {visibleItems.map(item => <button key={item.label} type="button" role="menuitem"
      aria-haspopup={item.submenu ? "menu" : undefined} aria-expanded={item.submenu ? child?.item.label === item.label : undefined}
      onMouseEnter={e => reveal(item, e.currentTarget, false)}
      onKeyDown={e => {
        if (e.key === "ArrowRight" && item.submenu) { e.preventDefault(); e.stopPropagation(); reveal(item, e.currentTarget, true); }
      }}
      onClick={e => {
        if (item.submenu) reveal(item, e.currentTarget, true);
        else { item.onClick?.(); onClose(); }
      }}
      className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-slate-100 focus-visible:outline-indigo-500 dark:hover:bg-neutral-800 ${
        item.danger ? "text-red-700 dark:text-red-400" : "text-slate-700 dark:text-neutral-200"
      } ${child?.item.label === item.label ? "bg-slate-100 dark:bg-neutral-800" : ""}`}>
      {item.icon && <item.icon aria-hidden="true" className="size-4 shrink-0 opacity-75" />}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{item.label}</span>
        {item.description !== undefined && <span className="line-clamp-2 text-[11px] leading-4 text-slate-400 dark:text-neutral-500">
          {item.description}</span>}
      </span>
      {item.checked === true && <span aria-hidden="true" className="shrink-0 text-[11px] leading-none text-amber-600 dark:text-amber-400">✓</span>}
      {item.submenu && <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0" />}
    </button>)}
    {search && tokens.length > 0 && visibleItems.length === 0 && <p role="status" className="px-2.5 py-3 text-sm text-slate-500 dark:text-neutral-400">
      No nodes match “{query.trim()}”.
    </p>}
    {child?.item.submenu && <MenuPanel key={child.item.label} label={child.item.label} items={child.item.submenu}
      search={child.item.search} style={child.style} focusFirst={child.focus} onClose={onClose}
      onBack={() => { child.opener.focus(); setChild(null); }} />}
  </div>;
}

export default function ContextMenu({ x, y, items, onClose, label = "Canvas actions", search }: {
  x: number; y: number; items: ContextMenuItem[]; onClose: () => void; label?: string; search?: MenuSearch | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);
  const panelWidth = menuWidth(items, search);
  return createPortal(<div ref={root}><MenuPanel label={label} items={items} onClose={onClose} search={search}
    style={position(x, y, items.length, panelWidth)} focusFirst /></div>, document.body);
}
