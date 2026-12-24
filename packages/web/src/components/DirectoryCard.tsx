import type { Organization, Project } from "@flowistry/core";
import Link from "./Link.js";
import { BuildingIcon, ChevronRightIcon, FolderIcon } from "./icons.js";

/** Whole-card link for the two levels of the workspace directory. */
export default function DirectoryCard({ entity, to, kind }: {
  entity: Organization | Project; to: string; kind: "Organization" | "Project";
}) {
  const Icon = kind === "Project" ? FolderIcon : BuildingIcon;
  return <Link to={to} className="group flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-colors hover:border-indigo-400 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-indigo-400/60">
    <div className="flex items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600 group-hover:text-indigo-600 dark:bg-neutral-800 dark:text-neutral-300 dark:group-hover:text-indigo-300"><Icon aria-hidden="true" className="size-5" /></span>
      <div className="min-w-0">
        <h3 className="break-words font-semibold leading-tight text-slate-950 dark:text-neutral-100">{entity.name}</h3>
        <span className="block truncate font-mono text-xs text-slate-500 dark:text-neutral-400">{entity.slug}</span>
      </div>
    </div>
    <p className="my-4 line-clamp-2 grow text-sm leading-relaxed text-slate-600 dark:text-neutral-300">{entity.description || "No description yet."}</p>
    <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-neutral-800 dark:text-neutral-400">
      <span>Created <time dateTime={entity.createdAt}>{new Date(entity.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</time></span>
      <ChevronRightIcon aria-hidden="true" className="size-4 text-indigo-600 dark:text-indigo-400" />
    </div>
  </Link>;
}
