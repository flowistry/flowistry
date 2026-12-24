import { useEffect, useRef, useState } from "react";
import type { TicketStatusColor, TicketStatusIcon } from "@flowistry/core";
import { StatusIcon } from "./StatusIcon.js";
import { ChevronDownIcon, SuccessIcon } from "./icons.js";
import { inputCls } from "./ui.js";

/** One choice in an `IconSelect`; icon + color come from the board vocabulary. */
export interface IconOption {
  value: string;
  label: string;
  icon: TicketStatusIcon;
  color: TicketStatusColor;
}

/**
 * A select whose options carry the board icons — a native `<select>` cannot put
 * an SVG inside `<option>`. Same box as `inputCls`, opens a listbox on click,
 * closes on choice, outside click or Escape.
 */
export function IconSelect({ value, options, onChange, disabled = false, label, idleClassName }: {
  value: string; options: IconOption[]; onChange: (value: string) => void; disabled?: boolean; label: string;
  /** Inline editing: show a plain value until the listbox opens. */
  idleClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = options.find(o => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return <div ref={root} className="relative" onBlur={e => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
  }}>
    <button ref={trigger} type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={label}
      className={`${!open && idleClassName ? idleClassName : inputCls} group flex h-9 cursor-pointer items-center gap-2 text-left disabled:cursor-default`
        + (open ? " border-indigo-500 ring-2 ring-indigo-100 dark:focus:ring-indigo-500/20" : "")}
      onClick={() => setOpen(o => !o)}>
      {current !== undefined && <StatusIcon name={current.icon} color={current.color} className="size-4 shrink-0" />}
      <span className="min-w-0 flex-1 truncate">{current?.label ?? "None"}</span>
      <ChevronDownIcon aria-hidden="true" className={`size-4 shrink-0 text-slate-400 dark:text-neutral-500 ${
        idleClassName && !open ? disabled ? "invisible" : "opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" : ""}`} />
    </button>
    {open && <ul role="listbox" aria-label={label}
      className="absolute left-0 top-10 z-30 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
      {options.map(option => <li key={option.value} role="option" aria-selected={option.value === value}>
        <button type="button" disabled={disabled}
          className={`flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-slate-100 disabled:cursor-default dark:hover:bg-neutral-800 ${
            option.value === value ? "text-indigo-600 dark:text-indigo-400" : "text-slate-700 dark:text-neutral-200"}`}
          onClick={() => { onChange(option.value); setOpen(false); trigger.current?.focus(); }}>
          <StatusIcon name={option.icon} color={option.color} className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{option.label}</span>
          {option.value === value && <SuccessIcon aria-hidden="true" className="size-3.5 shrink-0" />}
        </button>
      </li>)}
    </ul>}
  </div>;
}
