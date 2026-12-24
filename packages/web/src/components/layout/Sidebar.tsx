import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { Board, Organization, Product, Project } from "@flowistry/core";
import { navigate, paths } from "../../router.js";
import Link from "../Link.js";
import Popover, { type PopoverPosition } from "../Popover.js";
import { StatusIcon, statusChipClass } from "../StatusIcon.js";
import {
  ActivityIcon,
  ArrowLeftIcon,
  BoardsIcon,
  BookOpenIcon,
  BuildingIcon,
  CheckIcon,
  ChevronDownIcon,
  ErrorIcon,
  FileTextIcon,
  FolderIcon,
  HomeIcon,
  PackageIcon,
  PipelineIcon,
  PlusIcon,
  RepoIcon,
  RunningIcon,
  SettingsIcon,
  SidebarCollapseIcon,
  SidebarExpandIcon,
  SignOutIcon,
  UserIcon,
  UsersIcon,
} from "../icons.js";

export interface SidebarRunStatus {
  /** Pipelines whose latest run is queued or running. */
  active: number;
  /** Pipelines whose latest run failed or was interrupted. */
  failed: number;
}

export type SidebarContext =
  | { kind: "global" }
  | { kind: "profile"; userName: string }
  | { kind: "org"; org: Organization }
  | { kind: "product"; org: Organization; product: Product; products: Product[]; projects: Project[] }
  | {
    kind: "project"; org: Organization; project: Project; products: Product[]; projects: Project[];
    newBoard?: (() => void) | undefined;
  };

interface NavItem {
  key: string;
  label: string;
  to: string;
  icon: LucideIcon;
}

interface NavGroup {
  key: string;
  label: string;
  items: NavItem[];
}

interface Props {
  context: SidebarContext;
  /** Active nav key: "overview", "projects", "boards", … */
  active: string;
  /** Project boards listed under Boards in the project sidebar. */
  boards?: Board[] | undefined;
  /** Highlighted board when a specific board route is open. */
  activeBoardId?: string | undefined;
  /** Signed-in user shown in the pinned account block. */
  userName: string;
  /** Live pipeline status shown beside Pipelines / Run logs. */
  runStatus?: SidebarRunStatus | undefined;
  /** Shown as a button in the profile hub. */
  onLogout: () => void;
}

function layoutFor(context: SidebarContext): { groups: NavGroup[]; footer: NavItem[] } {
  switch (context.kind) {
    case "global":
      return {
        groups: [{
          key: "workspace", label: "Workspace",
          items: [{ key: "orgs", label: "Organizations", to: paths.orgs(), icon: BuildingIcon }],
        }],
        footer: [{ key: "settings", label: "Flowistry Settings", to: paths.settings(), icon: SettingsIcon }],
      };
    case "profile":
      return {
        groups: [{
          key: "account", label: "Account",
          items: [{ key: "overview", label: "Overview", to: paths.profile(), icon: UserIcon }],
        }],
        footer: [],
      };
    case "org":
      return {
        groups: [{
          key: "organization", label: "Organization",
          items: [
            { key: "overview", label: "Overview", to: paths.org(context.org.slug), icon: HomeIcon },
            { key: "projects", label: "Products", to: paths.org(context.org.slug, "projects"), icon: PackageIcon },
            { key: "members", label: "Members", to: paths.org(context.org.slug, "members"), icon: UsersIcon },
          ],
        }],
        footer: [{ key: "settings", label: "Org Settings", to: paths.org(context.org.slug, "settings"), icon: SettingsIcon }],
      };
    case "product":
      return {
        groups: [{
          key: "workspace", label: "Workspace",
          items: [{
            key: "overview", label: "Product overview",
            to: paths.product(context.org.slug, context.product.slug), icon: PackageIcon,
          }],
        }],
        footer: [],
      };
    case "project":
      return {
        groups: [
          {
            key: "workspace", label: "Workspace",
            items: [
              { key: "overview", label: "Overview", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug), icon: HomeIcon },
              { key: "boards", label: "Boards", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "boards"), icon: BoardsIcon },
              { key: "repos", label: "Repos", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "repos"), icon: RepoIcon },
            ],
          },
          {
            key: "automation", label: "Automation",
            items: [
              { key: "pipelines", label: "Pipelines", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "pipelines"), icon: PipelineIcon },
              { key: "logs", label: "Run logs", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "logs"), icon: ActivityIcon },
            ],
          },
          {
            key: "knowledge", label: "Knowledge",
            items: [
              { key: "memory", label: "Memory", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "memory"), icon: BookOpenIcon },
              { key: "prompts", label: "Prompt Library", to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "prompts"), icon: FileTextIcon },
            ],
          },
        ],
        footer: [{
          key: "settings", label: "Project Settings",
          to: paths.project(context.org.slug, context.project.productSlug, context.project.slug, "settings"), icon: SettingsIcon,
        }],
      };
  }
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map(part => part[0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70";
const activeItem = "bg-indigo-50 font-medium text-indigo-700 before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-indigo-600 before:content-[''] dark:bg-indigo-500/15 dark:text-indigo-300 dark:before:bg-indigo-400";
const inactiveItem = "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-100";

function itemClass(isActive: boolean, rail: boolean): string {
  return `relative flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-md text-sm transition-colors ${focusRing} ${rail ? "justify-center px-0" : "px-2.5"} md:h-9 ${isActive ? activeItem : inactiveItem}`;
}

function runIndicator(key: string, runStatus: SidebarRunStatus | undefined) {
  if (runStatus === undefined) return undefined;
  if (key === "pipelines" && runStatus.active > 0) {
    const label = `${runStatus.active} active run${runStatus.active === 1 ? "" : "s"}`;
    return { kind: "active" as const, count: runStatus.active, label };
  }
  if (key === "logs" && runStatus.failed > 0) {
    const label = `${runStatus.failed} pipeline${runStatus.failed === 1 ? "" : "s"} with a failed latest run`;
    return { kind: "failed" as const, count: runStatus.failed, label };
  }
  return undefined;
}

const menuHeading = "px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400";
const menuItem = `flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors ${focusRing}`;
const menuItemInactive = "text-slate-700 hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-800";
const menuItemActive = "bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300";

/** Compact project/product switcher with related projects, products and organization links. */
function ContextSwitcher({ context }: {
  context: Extract<SidebarContext, { kind: "project" | "product" }>;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<PopoverPosition | null>(null);
  const { org } = context;
  const isProject = context.kind === "project";
  const title = isProject ? context.project.name : context.product.name;
  const subtitle = isProject ? context.project.productName : org.name;
  const currentProductSlug = isProject ? context.project.productSlug : context.product.slug;

  function toggle() {
    if (open) { setOpen(false); return; }
    const rect = trigger.current?.getBoundingClientRect();
    if (rect === undefined) return;
    const margin = 8;
    const width = 288;
    setPosition({
      left: Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin)),
      top: rect.bottom + 6,
    });
    setOpen(true);
  }

  function go(to: string) {
    setOpen(false);
    navigate(to);
  }

  return <>
    <button
      ref={trigger}
      type="button"
      aria-haspopup="menu"
      aria-expanded={open}
      title={isProject ? "Switch project" : "Switch product"}
      onClick={toggle}
      className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${focusRing} hover:bg-slate-100 dark:hover:bg-neutral-800 ${
        open ? "bg-slate-100 dark:bg-neutral-800" : ""
      }`}
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
        {isProject
          ? <FolderIcon aria-hidden="true" className="size-4" />
          : <PackageIcon aria-hidden="true" className="size-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-slate-900 dark:text-neutral-100">{title}</span>
        <span className="block truncate text-[11px] text-slate-500 dark:text-neutral-400">{subtitle}</span>
      </span>
      <ChevronDownIcon aria-hidden="true" className={`size-3.5 shrink-0 text-slate-400 transition-transform dark:text-neutral-400 ${open ? "rotate-180" : ""}`} />
    </button>
    <Popover open={open} position={position} anchorRef={trigger} panelRef={panel}
      onClose={() => setOpen(false)} className="w-72 p-1.5">
      <div role="menu" aria-label={isProject ? "Project switcher" : "Product switcher"}>
        {isProject ? <>
          <p className={menuHeading}>Projects in {context.project.productName}</p>
          {context.projects.length === 0
            ? <p className="px-2.5 py-2 text-xs italic text-slate-500 dark:text-neutral-400">No projects yet</p>
            : context.projects.map(project => {
              const current = project.id === context.project.id;
              return <button key={project.id} type="button" role="menuitem"
                onClick={() => go(paths.project(org.slug, project.productSlug, project.slug))}
                className={`${menuItem} ${current ? menuItemActive : menuItemInactive}`}>
                <FolderIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400 dark:text-neutral-400" />
                <span className="min-w-0 flex-1 truncate">{project.name}</span>
                {current && <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />}
              </button>;
            })}
          <div className="my-1 border-t border-slate-100 dark:border-neutral-800" />
          <button type="button" role="menuitem"
            onClick={() => go(paths.product(org.slug, context.project.productSlug))}
            className={`${menuItem} ${menuItemInactive}`}>
            <PackageIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400 dark:text-neutral-400" />
            <span className="min-w-0 flex-1">
              <span className="block truncate">Product overview</span>
              <span className="block truncate text-[11px] text-slate-500 dark:text-neutral-400">{context.project.productName}</span>
            </span>
          </button>
        </> : <>
          <p className={menuHeading}>Products in {org.name}</p>
          {context.products.length === 0
            ? <p className="px-2.5 py-2 text-xs italic text-slate-500 dark:text-neutral-400">No products yet</p>
            : context.products.map(product => {
              const current = product.slug === currentProductSlug;
              return <button key={product.id} type="button" role="menuitem"
                onClick={() => go(paths.product(org.slug, product.slug))}
                className={`${menuItem} ${current ? menuItemActive : menuItemInactive}`}>
                <PackageIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400 dark:text-neutral-400" />
                <span className="min-w-0 flex-1 truncate">{product.name}</span>
                {current && <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />}
              </button>;
            })}
        </>}
        {isProject && context.products.length > 1 && <>
          <p className={`${menuHeading} mt-1`}>Products in {org.name}</p>
          {context.products.map(product => {
            const current = product.slug === currentProductSlug;
            return <button key={product.id} type="button" role="menuitem"
              onClick={() => go(paths.product(org.slug, product.slug))}
              className={`${menuItem} ${current ? menuItemActive : menuItemInactive}`}>
              <PackageIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400 dark:text-neutral-400" />
              <span className="min-w-0 flex-1 truncate">{product.name}</span>
              {current && <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />}
            </button>;
          })}
        </>}
        <div className="my-1 border-t border-slate-100 dark:border-neutral-800" />
        <button type="button" role="menuitem" onClick={() => go(paths.org(org.slug))}
          className={`${menuItem} ${menuItemInactive}`}>
          <BuildingIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400 dark:text-neutral-400" />
          <span className="min-w-0 flex-1 truncate">{org.name}</span>
          <span className="shrink-0 text-[11px] text-slate-500 dark:text-neutral-400">Organization</span>
        </button>
      </div>
    </Popover>
  </>;
}

/** Left navigation: compact context switcher, grouped hub items, pinned settings/account footer. */
export default function Sidebar({ context, active, boards = [], activeBoardId, userName, runStatus, onLogout }: Props) {
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [collapsed, setCollapsed] = useState(() => {
    try { return window.localStorage.getItem("flowistry:sidebar-collapsed") === "true"; }
    catch { return false; }
  });
  const [boardsCollapsed, setBoardsCollapsed] = useState(() => {
    try { return window.localStorage.getItem("flowistry:sidebar-boards-collapsed") === "true"; }
    catch { return false; }
  });
  useEffect(() => {
    try { window.localStorage.setItem("flowistry:sidebar-collapsed", String(collapsed)); }
    catch { /* storage may be unavailable */ }
  }, [collapsed]);
  useEffect(() => {
    try { window.localStorage.setItem("flowistry:sidebar-boards-collapsed", String(boardsCollapsed)); }
    catch { /* storage may be unavailable */ }
  }, [boardsCollapsed]);

  const rail = collapsed || !isDesktop;
  const { groups, footer } = layoutFor(context);

  function linkContent(item: NavItem, isActive: boolean): ReactNode {
    const ItemIcon = item.icon;
    const indicator = context.kind === "project" ? runIndicator(item.key, runStatus) : undefined;
    return <>
      <span className="relative grid shrink-0 place-items-center">
        <ItemIcon aria-hidden="true" className={`h-[18px] w-[18px] ${isActive ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400 dark:text-neutral-400"}`} />
        {rail && indicator !== undefined && <span aria-hidden="true"
          className={`absolute -right-0.5 -top-0.5 size-2 rounded-full ${indicator.kind === "active" ? "animate-pulse bg-indigo-500" : "bg-red-500"}`} />}
      </span>
      <span className={rail ? "sr-only" : "sr-only min-w-0 flex-1 md:not-sr-only"}>{item.label}</span>
      {!rail && indicator !== undefined && <span title={indicator.label}
        className={`ml-auto hidden shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums md:inline-flex ${
          indicator.kind === "active"
            ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
            : "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300"
        }`}>
        {indicator.kind === "active"
          ? <RunningIcon aria-hidden="true" className="size-3 animate-spin" />
          : <ErrorIcon aria-hidden="true" className="size-3" />}
        {indicator.count}
      </span>}
    </>;
  }

  function renderLink(item: NavItem, isActive: boolean): ReactNode {
    const indicator = context.kind === "project" ? runIndicator(item.key, runStatus) : undefined;
    const title = rail && indicator !== undefined ? `${item.label} — ${indicator.label}` : item.label;
    return <Link key={item.key} to={item.to} title={title} aria-current={isActive ? "page" : undefined}
      className={itemClass(isActive, rail)}>
      {linkContent(item, isActive)}
    </Link>;
  }

  const renderGroup = (group: NavGroup) => <div key={group.key} role="group"
    aria-labelledby={`sidebar-group-${group.key}`} className="flex flex-col gap-1">
    <p id={`sidebar-group-${group.key}`} className={
      rail ? "sr-only" : "hidden px-2.5 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 md:block dark:text-neutral-400"
    }>{group.label}</p>
    {group.items.map(item => {
      if (item.key === "boards" && context.kind === "project") {
        const boardsActive = active === "boards";
        if (rail) {
          return <div key={item.key} className="flex flex-col gap-1">
            {renderLink(item, boardsActive)}
            {context.newBoard && <button type="button" title="New board" aria-label="New board"
              onClick={context.newBoard} className={itemClass(false, true)}>
              <PlusIcon aria-hidden="true" className="size-[18px] text-slate-400 dark:text-neutral-400" />
            </button>}
          </div>;
        }
        const isActive = boardsActive && activeBoardId === undefined;
        return <div key={item.key}>
          <button
            type="button"
            title={boardsCollapsed ? "Expand boards" : "Collapse boards"}
            aria-expanded={!boardsCollapsed}
            aria-controls="sidebar-boards-list"
            onClick={() => setBoardsCollapsed(current => !current)}
            className={itemClass(isActive, false)}
          >
            <span className="relative grid shrink-0 place-items-center">
              <BoardsIcon aria-hidden="true" className={`h-[18px] w-[18px] ${isActive ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400 dark:text-neutral-400"}`} />
            </span>
            <span className="sr-only flex-1 text-left md:not-sr-only">{item.label}</span>
            <ChevronDownIcon aria-hidden="true" className={`ml-auto hidden h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform md:block dark:text-neutral-400 ${boardsCollapsed ? "-rotate-90" : ""}`} />
          </button>
          <div
            className={`ml-3 mt-1 hidden border-l border-slate-200 pl-2 transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none md:grid dark:border-neutral-800 ${
              boardsCollapsed ? "grid-rows-[0fr]" : "grid-rows-[1fr]"
            }`}
            aria-hidden={boardsCollapsed || undefined}
            inert={boardsCollapsed || undefined}
          >
            <div className="min-h-0 overflow-hidden">
              <ul id="sidebar-boards-list" aria-label="Boards" className="flex flex-col gap-1">
                {boards.map(board => {
                  const selected = boardsActive && activeBoardId === board.id;
                  return <li key={board.id}>
                    <Link
                      to={paths.board(context.org.slug, context.project.productSlug, context.project.slug, board.id)}
                      title={board.name}
                      aria-current={selected ? "page" : undefined}
                      tabIndex={boardsCollapsed ? -1 : undefined}
                      className={`relative flex h-8 min-w-0 items-center gap-2.5 rounded-md px-2 text-sm transition-colors ${focusRing} ${
                        selected
                          ? "bg-indigo-50 font-medium text-indigo-700 before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-indigo-600 before:content-[''] dark:bg-indigo-500/15 dark:text-indigo-300 dark:before:bg-indigo-400"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
                      }`}
                    >
                      <span className={`grid size-6 shrink-0 place-items-center rounded-md ${statusChipClass(board.color)}`}>
                        <StatusIcon name={board.icon} color={board.color} className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{board.name}</span>
                      {board.ticketCount !== undefined && board.ticketCount > 0 && <span
                        aria-label={`${board.ticketCount} ticket${board.ticketCount === 1 ? "" : "s"}`}
                        className={`min-w-5 shrink-0 rounded-full px-1.5 py-0.5 text-center text-[11px] font-medium tabular-nums ${
                          selected
                            ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/25 dark:text-indigo-200"
                            : "bg-slate-100 text-slate-600 dark:bg-neutral-800 dark:text-neutral-300"
                        }`}>{board.ticketCount}</span>}
                    </Link>
                  </li>;
                })}
                {context.newBoard && <li><button type="button" tabIndex={boardsCollapsed ? -1 : undefined}
                  onClick={context.newBoard}
                  className={`flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm text-slate-600 transition-colors hover:bg-slate-100 hover:text-indigo-600 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-indigo-300 ${focusRing}`}>
                  <span className="grid size-6 place-items-center"><PlusIcon aria-hidden="true" className="size-4" /></span>New board
                </button></li>}
                {!context.newBoard && boards.length === 0 && <li className="px-2 py-1.5 text-xs italic text-slate-500 dark:text-neutral-400">No boards</li>}
              </ul>
            </div>
          </div>
        </div>;
      }
      return renderLink(item, item.key === active);
    })}
  </div>;

  return (
    <aside className={`sticky top-12 z-20 flex h-[calc(100dvh-3rem)] shrink-0 self-start flex-col overflow-hidden border-r border-slate-200 bg-white transition-[width] duration-200 ease-out motion-reduce:transition-none dark:border-neutral-800 dark:bg-neutral-900 ${
      collapsed ? "w-14" : "w-14 md:w-52 xl:w-60"
    }`}>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {context.kind === "project" && !rail && (
          <div className="hidden px-2 pb-1 pt-3 md:block">
            <ContextSwitcher context={context} />
          </div>
        )}
        {context.kind === "product" && !rail && (
          <div className="hidden px-2 pb-1 pt-3 md:block">
            <ContextSwitcher context={context} />
          </div>
        )}
        {context.kind === "org" && !rail && (
          <div className="hidden px-4 pb-1 pt-4 md:block">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400">Organization</p>
            <p className="mt-0.5 truncate text-sm font-semibold text-slate-900 dark:text-neutral-100">{context.org.name}</p>
          </div>
        )}
        {context.kind === "profile" && !rail && (
          <div className="hidden px-4 pb-1 pt-4 md:block">
            <Link
              to={paths.orgs()}
              className={`inline-flex items-center gap-1 rounded text-xs text-slate-500 transition-colors hover:text-indigo-600 dark:text-neutral-400 dark:hover:text-indigo-400 ${focusRing}`}
            >
              <ArrowLeftIcon aria-hidden="true" className="h-3.5 w-3.5" />
              Organizations
            </Link>
            <p className="mt-2 truncate text-sm font-semibold text-slate-900 dark:text-neutral-100">{context.userName}</p>
          </div>
        )}
        {context.kind === "global" && !rail && (
          <p className="hidden px-4 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 md:block dark:text-neutral-400">
            Workspace
          </p>
        )}

        <nav className={`mt-3 flex flex-col gap-4 ${rail ? "px-1.5" : "px-1.5 md:px-2"}`} aria-label="Primary">
          {groups.map(renderGroup)}
        </nav>

        {context.kind === "product" && !rail && (
          <div className="mt-4 flex flex-col gap-1 px-2">
            <p className="px-2.5 pb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
              Projects <span className="ml-1 font-normal tabular-nums">{context.projects.length}</span>
            </p>
            <div className="flex flex-col gap-1 border-l border-slate-200 pl-2 dark:border-neutral-800">
              {context.projects.map(project => <Link
                key={project.id}
                to={paths.project(context.org.slug, context.product.slug, project.slug)}
                title={project.name}
                className={`relative flex h-8 min-w-0 items-center gap-2 rounded-md px-2 text-sm text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-100 ${focusRing}`}
              >
                <FolderIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400 dark:text-neutral-400" />
                <span className="min-w-0 flex-1 truncate">{project.name}</span>
              </Link>)}
              {context.projects.length === 0 && <p className="px-2 py-1.5 text-xs italic text-slate-500 dark:text-neutral-400">No projects yet</p>}
            </div>
          </div>
        )}
      </div>

      <div className={`shrink-0 border-t border-slate-200 py-2 dark:border-neutral-800 ${rail ? "px-1.5" : "px-1.5 md:px-2"}`}>
        {footer.length > 0 && <div className="flex flex-col gap-1">
          {footer.map(item => renderLink(item, item.key === active))}
        </div>}
        {footer.length > 0 && <div className="my-2 border-t border-slate-200 dark:border-neutral-800" />}
        <div className={`flex gap-1 ${rail ? "flex-col items-center" : "flex-col md:flex-row md:items-center"}`}>
          <Link
            to={paths.profile()}
            title={`Profile — ${userName}`}
            aria-current={context.kind === "profile" ? "page" : undefined}
            className={`flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 text-sm text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-100 ${focusRing} ${
              rail ? "h-11 w-full justify-center md:h-11" : "h-11 w-full justify-center md:h-9 md:flex-1 md:justify-start"
            }`}
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-indigo-500 text-[11px] font-semibold text-white">
              {initials(userName)}
            </span>
            <span className={rail ? "sr-only" : "sr-only md:not-sr-only md:truncate"}>{userName}</span>
          </Link>
          <div className={`flex items-center gap-1 ${rail ? "flex-col" : "justify-center"}`}>
            <button
              type="button"
              onClick={onLogout}
              title="Sign out"
              aria-label="Sign out"
              className={`grid size-11 shrink-0 cursor-pointer place-items-center rounded-md text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700 dark:text-neutral-400 dark:hover:bg-red-500/10 dark:hover:text-red-400 md:size-9 ${focusRing}`}
            >
              <SignOutIcon aria-hidden="true" className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed(current => !current)}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              className={`hidden size-9 shrink-0 cursor-pointer place-items-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100 md:grid ${focusRing}`}
            >
              {collapsed
                ? <SidebarExpandIcon aria-hidden="true" className="h-[18px] w-[18px]" />
                : <SidebarCollapseIcon aria-hidden="true" className="h-[18px] w-[18px]" />}
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
