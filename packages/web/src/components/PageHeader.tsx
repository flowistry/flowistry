import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ChevronRightIcon } from "./icons.js";
import Link from "./Link.js";

export interface Crumb {
  label: string;
  /** Omit for the current page. */
  to?: string;
}

interface Props {
  crumbs: Crumb[];
  title: string;
  titleControl?: ReactNode;
  /** Small type pill beside the title, e.g. Product or Project. */
  badge?: string;
  subtitle?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  icon?: LucideIcon;
}

/** White band above the content: breadcrumb trail, page title, action buttons. */
export default function PageHeader({ crumbs, title, titleControl, badge, subtitle, actions, children, icon: Icon }: Props) {
  return (
    <header className="border-b border-slate-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
      <div className="px-4 py-5 sm:px-8 sm:py-6">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs text-slate-500 dark:text-neutral-400">
        {crumbs.map((c, i) => (
          <span key={i} className="flex min-w-0 items-center gap-1 break-all">
            {i > 0 && <ChevronRightIcon className="h-3.5 w-3.5 text-slate-300 dark:text-neutral-600" />}
            {c.to !== undefined ? (
              <Link to={c.to} className="rounded transition-colors hover:text-indigo-600 dark:hover:text-indigo-400">
                {c.label}
              </Link>
            ) : (
              <span className="font-medium text-slate-700 dark:text-neutral-300">{c.label}</span>
            )}
          </span>
        ))}
      </nav>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <div className={`flex min-w-0 items-center gap-3 ${titleControl ? "flex-[1_1_20rem]" : ""}`}>
          {Icon && <span className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-400/25 dark:bg-indigo-400/10 dark:text-indigo-300">
            <Icon aria-hidden="true" className="size-5" />
          </span>}
          <div className={`min-w-0 ${titleControl ? "flex-1" : ""}`}>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className={titleControl ? "sr-only" : "break-words text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl dark:text-neutral-50"}>{title}</h1>
              {titleControl}
              {badge !== undefined && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-indigo-700 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30">{badge}</span>}
            </div>
            {subtitle !== undefined && <p className="mt-1 text-sm text-slate-600 dark:text-neutral-400">{subtitle}</p>}
          </div>
        </div>
        {actions !== undefined && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      {children}
      </div>
    </header>
  );
}
