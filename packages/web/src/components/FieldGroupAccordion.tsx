import type { ReactNode } from "react";
import type { FieldGroupDefinition, TicketStatusColor } from "@flowistry/core";
import { StatusIcon } from "./StatusIcon.js";
import { ChevronDownIcon, ChevronRightIcon } from "./icons.js";

const headerTint: Record<TicketStatusColor, string> = {
  slate: "bg-slate-100/80 dark:bg-neutral-800/60",
  red: "bg-red-50/90 dark:bg-red-500/10",
  orange: "bg-orange-50/90 dark:bg-orange-500/10",
  amber: "bg-amber-50/90 dark:bg-amber-500/10",
  green: "bg-green-50/90 dark:bg-green-500/10",
  teal: "bg-teal-50/90 dark:bg-teal-500/10",
  cyan: "bg-cyan-50/90 dark:bg-cyan-500/10",
  blue: "bg-blue-50/90 dark:bg-blue-500/10",
  indigo: "bg-indigo-50/90 dark:bg-indigo-500/10",
  violet: "bg-violet-50/90 dark:bg-violet-500/10",
  pink: "bg-pink-50/90 dark:bg-pink-500/10",
};

/**
 * Shared accordion shell for field groups: tinted header with the group icon, name, count and
 * description, and a slightly contrasting body. Used by field settings, ticket editing and the
 * new-ticket form so every group looks and behaves the same.
 */
export default function FieldGroupAccordion({
  group, expanded, onToggle, countLabel, badges, leading, actions, children, overlay, footer,
  className = "", borderClassName = "border-slate-200 dark:border-neutral-800", bodyClassName = "",
  ariaLabel, dragGroup,
}: {
  group: Pick<FieldGroupDefinition, "name" | "description" | "icon" | "color">;
  expanded: boolean;
  onToggle: () => void;
  countLabel?: ReactNode | undefined;
  badges?: ReactNode | undefined;
  leading?: ReactNode | undefined;
  actions?: ReactNode | undefined;
  children: ReactNode;
  overlay?: ReactNode | undefined;
  footer?: ReactNode | undefined;
  className?: string | undefined;
  borderClassName?: string | undefined;
  bodyClassName?: string | undefined;
  ariaLabel?: string | undefined;
  dragGroup?: string | undefined;
}) {
  return <section
    {...(dragGroup !== undefined ? { "data-drag-group": dragGroup } : {})}
    aria-label={ariaLabel ?? `Group ${group.name}`}
    className={`relative rounded-xl border bg-white transition-[border-color,background-color,box-shadow,opacity] dark:bg-neutral-900 ${borderClassName} ${className}`}
  >
    {overlay}
    <div className={`flex flex-wrap items-start gap-2 rounded-t-[11px] px-2 py-2.5 transition-colors @xl:px-3 ${headerTint[group.color] ?? headerTint.slate} ${
      expanded ? "border-b border-slate-200/80 dark:border-neutral-800" : "rounded-b-[11px]"
    }`}>
      {leading}
      <button type="button" aria-label={`${expanded ? "Collapse" : "Expand"} ${group.name}`} aria-expanded={expanded}
        onClick={onToggle}
        className="flex min-h-7 min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60">
        <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md text-slate-500 transition-colors hover:bg-white/80 hover:text-slate-800 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-neutral-100">
          {expanded ? <ChevronDownIcon className="size-4" aria-hidden="true" /> : <ChevronRightIcon className="size-4" aria-hidden="true" />}
        </span>
        <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-white/80 shadow-xs ring-1 ring-black/[0.04] dark:bg-neutral-900/50 dark:ring-white/5">
          <StatusIcon name={group.icon} color={group.color} className="size-3.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{group.name}</span>
            {countLabel !== undefined && <span className="text-xs font-normal text-slate-500 dark:text-neutral-400">{countLabel}</span>}
            {badges}
          </span>
          {group.description.trim() !== "" && <span className="mt-0.5 block whitespace-pre-line break-words text-xs font-normal text-slate-500 dark:text-neutral-400">{group.description}</span>}
        </span>
      </button>
      {actions !== undefined && <div className="ml-auto shrink-0">{actions}</div>}
    </div>
    {expanded && <div className={`rounded-b-xl bg-slate-50/55 px-3 pb-1 dark:bg-neutral-950/25 ${bodyClassName}`}>{children}</div>}
    {footer}
  </section>;
}
