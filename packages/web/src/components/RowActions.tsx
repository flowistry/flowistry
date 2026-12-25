import { useId, useRef } from "react";
import type { LucideIcon } from "lucide-react";
import { MoreIcon } from "./icons.js";

interface Action {
  label: string;
  icon: LucideIcon;
  danger?: boolean;
  run: () => void;
}

/** A native popover keeps row actions above neighboring cards, with Escape and light dismissal. */
export default function RowActions({ label, actions, disabled = false }: { label: string; actions: Action[]; disabled?: boolean }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  return <div className="shrink-0" onClick={event => event.stopPropagation()}>
    <button ref={trigger} type="button" aria-label={label} title={label} popoverTarget={id} disabled={disabled}
      className="grid size-8 cursor-pointer place-items-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 disabled:cursor-default disabled:opacity-45 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-white pointer-coarse:size-11">
      <MoreIcon aria-hidden="true" className="size-4.5" />
    </button>
    <div ref={panel} id={id} popover="auto" role="group" aria-label={label}
      onBeforeToggle={event => {
        if (event.newState !== "open") return;
        const rect = trigger.current!.getBoundingClientRect();
        const above = window.innerHeight - rect.bottom < actions.length * 44 + 20 && rect.top > window.innerHeight / 2;
        Object.assign(event.currentTarget.style, {
          right: `${Math.max(8, window.innerWidth - rect.right)}px`,
          top: above ? "auto" : `${rect.bottom + 4}px`,
          bottom: above ? `${window.innerHeight - rect.top + 4}px` : "auto",
          transformOrigin: above ? "bottom right" : "top right",
        });
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.hidePopover();
      }}
      className="fixed inset-auto m-0 w-44 rounded-lg border border-slate-200 bg-white p-1 shadow-lg animate-[popover-in_160ms_ease-out] motion-reduce:animate-none dark:border-neutral-700 dark:bg-neutral-800">
      {actions.map(({ icon: Icon, label, danger, run }) => <button key={label} type="button"
        className={`flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm pointer-coarse:min-h-11 ${danger
          ? "text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-400/10"
          : "text-slate-700 hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-700"}`}
        onClick={() => { panel.current?.hidePopover(); trigger.current?.focus(); run(); }}>
        <Icon aria-hidden="true" className="size-4" />{label}
      </button>)}
    </div>
  </div>;
}
