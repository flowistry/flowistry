import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

interface Props {
  icon: LucideIcon;
  title: string;
  description: string;
  children?: ReactNode;
}

/** Friendly blank-page placeholder: dashed card, icon badge, one-line promise. */
export default function EmptyState({ icon: Icon, title, description, children }: Props) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center sm:py-14 dark:border-neutral-700 dark:bg-neutral-900/60">
      <span className="grid size-12 place-items-center rounded-xl border border-slate-200 bg-white text-indigo-600 shadow-sm dark:border-neutral-700 dark:bg-neutral-800 dark:text-indigo-300">
        <Icon aria-hidden="true" className="size-6" strokeWidth={1.5} />
      </span>
      <h3 className="mt-4 text-base font-semibold tracking-tight text-slate-900 dark:text-neutral-100">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-neutral-400">{description}</p>
      {children !== undefined && <div className="mt-5">{children}</div>}
    </div>
  );
}
