import { useEffect, useState } from "react";
import type { LucideIcon } from "lucide-react";
import type { Board, Organization, Product, Project } from "@flowistry/core";
import { paths } from "../../router.js";
import Link from "../Link.js";
import { StatusIcon, statusChipClass } from "../StatusIcon.js";
import {
  ActivityIcon,
  ArrowLeftIcon,
  BoardsIcon,
  BookOpenIcon,
  BuildingIcon,
  ChevronDownIcon,
  FolderIcon,
  HomeIcon,
  PackageIcon,
  PlusIcon,
  PipelineIcon,
  RepoIcon,
  SettingsIcon,
  SignOutIcon,
  UserIcon,
  UsersIcon,
} from "../icons.js";

export type SidebarContext =
  | { kind: "global" }
  | { kind: "profile"; userName: string }
  | { kind: "org"; org: Organization }
  | { kind: "product"; org: Organization; product: Product; projects: Project[] }
  | { kind: "project"; org: Organization; project: Project; newBoard?: (() => void) | undefined };

interface NavItem {
  key: string;
  label: string;
  to: string;
  icon: LucideIcon;
}

interface Props {
  context: SidebarContext;
  /** Active nav key: "overview", "projects", "boards", … */
  active: string;
  /** Project boards listed under Boards in the project sidebar. */
  boards?: Board[];
  /** Highlighted board when a specific board route is open. */
  activeBoardId?: string | undefined;
  /** Shown as a button in the profile hub. */
  onLogout: () => void;
}

function navFor(context: SidebarContext): NavItem[] {
  switch (context.kind) {
    case "global":
      return [
        { key: "orgs", label: "Organizations", to: paths.orgs(), icon: BuildingIcon },
        { key: "settings", label: "Flowistry Settings", to: paths.settings(), icon: SettingsIcon },
      ];
    case "profile":
      // Profile hub — more pages (tokens, preferences…) land here later.
      return [{ key: "overview", label: "Overview", to: paths.profile(), icon: UserIcon }];
    case "org":
      return [
        { key: "overview", label: "Overview", to: paths.org(context.org.slug), icon: HomeIcon },
        { key: "projects", label: "Products", to: paths.org(context.org.slug, "projects"), icon: PackageIcon },
        { key: "members", label: "Members", to: paths.org(context.org.slug, "members"), icon: UsersIcon },
        { key: "settings", label: "Org Settings", to: paths.org(context.org.slug, "settings"), icon: SettingsIcon },
      ];
    case "product":
      return [
        { key: "overview", label: "Product overview", to: paths.product(context.org.slug, context.product.slug), icon: PackageIcon },
      ];
    case "project":
      return [
        { key: "overview", label: "Overview", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug), icon: HomeIcon },
        { key: "boards", label: "Boards", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "boards"), icon: BoardsIcon },
        { key: "repos", label: "Repos", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "repos"), icon: RepoIcon },
        { key: "pipelines", label: "Pipelines", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "pipelines"), icon: PipelineIcon },
        { key: "logs", label: "Run logs", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "logs"), icon: ActivityIcon },
        { key: "memory", label: "Memory", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "memory"), icon: BookOpenIcon },
        { key: "settings", label: "Project Settings", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "settings"), icon: SettingsIcon },
      ];
  }
}

/** Left navigation: context header (org/project) + hub items. */
export default function Sidebar({ context, active, boards = [], activeBoardId, onLogout }: Props) {
  const nav = navFor(context);
  const [boardsCollapsed, setBoardsCollapsed] = useState(() => {
    try { return window.localStorage.getItem("flowistry:sidebar-boards-collapsed") === "true"; }
    catch { return false; }
  });
  useEffect(() => {
    try { window.localStorage.setItem("flowistry:sidebar-boards-collapsed", String(boardsCollapsed)); }
    catch { /* storage may be unavailable */ }
  }, [boardsCollapsed]);

  return (
    <aside className="sticky top-12 z-20 flex h-[calc(100dvh-3rem)] w-14 shrink-0 self-start flex-col overflow-y-auto overscroll-contain border-r border-slate-200 bg-white md:w-52 xl:w-60 dark:border-neutral-800 dark:bg-neutral-900">
      {context.kind === "project" && (
        <div className="hidden px-4 pb-1 pt-4 md:block">
          <Link
            to={paths.org(context.org.slug)}
            className="inline-flex items-center gap-1 text-xs text-slate-400 dark:text-neutral-500 transition-colors hover:text-indigo-600 dark:hover:text-indigo-400"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5" />
            {context.org.name}
          </Link>
          <Link
            to={paths.product(context.org.slug, context.project.productSlug)}
            className="mt-2 flex items-center gap-1 truncate text-[11px] font-medium uppercase tracking-wide text-slate-400 transition-colors hover:text-indigo-600 dark:text-neutral-500 dark:hover:text-indigo-400"
            title={`Back to product ${context.project.productName}`}
          >
            <PackageIcon aria-hidden="true" className="size-3.5 shrink-0" />
            {context.project.productName}
          </Link>
          <p className="mt-0.5 truncate text-sm font-semibold text-slate-900 dark:text-neutral-100">{context.project.name}</p>
        </div>
      )}
      {context.kind === "product" && (
        <div className="hidden px-4 pb-1 pt-4 md:block">
          <Link
            to={paths.org(context.org.slug, "projects")}
            className="inline-flex items-center gap-1 text-xs text-slate-400 dark:text-neutral-500 transition-colors hover:text-indigo-600 dark:hover:text-indigo-400"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5" />
            All products
          </Link>
          <p className="mt-2 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-neutral-500">
            <PackageIcon aria-hidden="true" className="size-3.5" />Product
          </p>
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-neutral-100" title={context.product.name}>{context.product.name}</p>
          <p className="truncate text-xs text-slate-400 dark:text-neutral-500">{context.org.name}</p>
        </div>
      )}
      {context.kind === "profile" && (
        <div className="hidden px-4 pb-1 pt-4 md:block">
          <Link
            to={paths.orgs()}
            className="inline-flex items-center gap-1 text-xs text-slate-400 dark:text-neutral-500 transition-colors hover:text-indigo-600 dark:hover:text-indigo-400"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5" />
            Organizations
          </Link>
          <p className="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-neutral-100">{context.userName}</p>
        </div>
      )}
      {context.kind === "org" && (
        <p className="hidden truncate px-4 pb-1 pt-4 text-xs font-semibold text-slate-500 md:block dark:text-neutral-400">
          {context.org.name}
        </p>
      )}
      {context.kind === "global" && (
        <p className="hidden px-4 pb-1 pt-4 text-xs font-semibold text-slate-500 md:block dark:text-neutral-400">
          Workspace
        </p>
      )}

      <nav className="mt-3 flex flex-col gap-1 px-2" aria-label="Primary">
        {nav.map((item) => {
          const isActive = item.key === active && !(item.key === "boards" && activeBoardId !== undefined);
          const ItemIcon = item.icon;
          if (item.key === "boards" && context.kind === "project") {
            return <div key={item.key}>
              <button
                type="button"
                title={boardsCollapsed ? "Expand boards" : "Collapse boards"}
                aria-expanded={!boardsCollapsed}
                aria-controls="sidebar-boards-list"
                onClick={() => setBoardsCollapsed(c => !c)}
                className={`flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors ${
                  isActive
                    ? "bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
                }`}
              >
                <ItemIcon className={`h-[18px] w-[18px] shrink-0 ${isActive ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400 dark:text-neutral-500"}`} />
                <span className="sr-only md:not-sr-only md:flex-1 md:text-left">{item.label}</span>
                <ChevronDownIcon aria-hidden="true" className={`ml-auto hidden h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform md:block dark:text-neutral-500 ${boardsCollapsed ? "-rotate-90" : ""}`} />
              </button>
              {context.newBoard && <button type="button" aria-label="New board" title="New board" onClick={context.newBoard}
                className="grid size-9 place-items-center rounded-md text-slate-500 hover:bg-slate-100 md:hidden dark:hover:bg-neutral-800"><PlusIcon className="size-4" /></button>}
              {!boardsCollapsed && <ul id="sidebar-boards-list" aria-label="Boards"
                className="ml-3 mt-1 hidden flex-col gap-1 border-l border-slate-200 pl-2 md:flex dark:border-neutral-800">
                {boards.map(board => {
                  const selected = active === "boards" && activeBoardId === board.id;
                  return <li key={board.id}>
                    <Link
                      to={paths.board(context.org.slug, context.project.productSlug, context.project.slug, board.id)}
                      title={board.name}
                      aria-current={selected ? "page" : undefined}
                      className={`flex h-8 min-w-0 items-center gap-2.5 rounded-md px-2 text-sm transition-colors ${
                        selected
                          ? "bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                          : "text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
                      }`}
                    >
                      <span className={`grid size-6 shrink-0 place-items-center rounded-md ${statusChipClass(board.color)}`}>
                        <StatusIcon name={board.icon} color={board.color} className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{board.name}</span>
                      {board.ticketCount !== undefined && <span className="shrink-0 text-[11px] tabular-nums text-slate-400 dark:text-neutral-500">{board.ticketCount}</span>}
                    </Link>
                  </li>;
                })}
                {context.newBoard && <li><button type="button" onClick={context.newBoard}
                  className="flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm text-slate-500 hover:bg-slate-100 hover:text-indigo-600 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-indigo-300">
                  <span className="grid size-6 place-items-center"><PlusIcon className="size-4" /></span>New board
                </button></li>}
                {!context.newBoard && boards.length === 0 && <li className="px-2 py-1.5 text-xs italic text-slate-400 dark:text-neutral-500">No boards</li>}
              </ul>}
            </div>;
          }
          return (
            <Link
              key={item.key}
              to={item.to}
              title={item.label}
              aria-current={isActive ? "page" : undefined}
              className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors ${
                isActive
                  ? "bg-indigo-50 dark:bg-indigo-500/15 font-medium text-indigo-700 dark:text-indigo-300"
                  : "text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 hover:text-slate-900 dark:hover:text-neutral-100"
              }`}
            >
              <ItemIcon className={`h-[18px] w-[18px] ${isActive ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400 dark:text-neutral-500"}`} />
              <span className="sr-only md:not-sr-only">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {context.kind === "product" && (
        <div className="mt-4 hidden flex-col gap-1 px-2 md:flex">
          <p className="px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-neutral-500">
            Projects <span className="ml-1 font-normal tabular-nums">{context.projects.length}</span>
          </p>
          <div className="flex flex-col gap-1 border-l border-slate-200 pl-2 dark:border-neutral-800">
            {context.projects.map(project => <Link
              key={project.id}
              to={paths.project(context.org.slug, context.product.slug, project.slug)}
              title={project.name}
              className="flex h-8 min-w-0 items-center gap-2 rounded-md px-2 text-sm text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
            >
              <FolderIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400 dark:text-neutral-500" />
              <span className="min-w-0 flex-1 truncate">{project.name}</span>
            </Link>)}
            {context.projects.length === 0 && <p className="px-2 py-1.5 text-xs italic text-slate-400 dark:text-neutral-500">No projects yet</p>}
          </div>
        </div>
      )}

      {context.kind === "profile" && (
        <div className="mt-2 px-2">
          <button
            onClick={onLogout}
            title="Sign out"
            className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm text-slate-600 transition-colors hover:bg-red-50 hover:text-red-700 dark:text-neutral-300 dark:hover:bg-red-500/10 dark:hover:text-red-400"
          >
            <SignOutIcon className="h-[18px] w-[18px] text-slate-400 dark:text-neutral-500" />
            <span className="sr-only md:not-sr-only">Sign out</span>
          </button>
        </div>
      )}

    </aside>
  );
}
