import { useState } from "react";
import type { AuthContext, Organization, Project } from "@flowistry/core";
import { navigate, paths } from "../../router.js";
import Link from "../Link.js";
import { currentTheme, setTheme, type Theme } from "../../theme.js";
import {
  BuildingIcon,
  CheckIcon,
  ChevronDownIcon,
  FolderIcon,
  FolderOpenIcon,
  GlobeIcon,
  LogoIcon,
  MoonIcon,
  SearchIcon,
  SunIcon,
} from "../icons.js";

interface Props {
  ctx: AuthContext;
  orgs: Organization[];
  currentOrg: Organization | null;
  /** Projects of the current organization (empty when none loaded). */
  projects: Project[];
  currentProject: Project | null;
  /** Highlight the user chip while the profile hub is open. */
  profileActive: boolean;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

const switcherButton = (open: boolean) =>
  `flex h-10 cursor-pointer items-center gap-2 rounded-xl border px-2 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-neutral-900 ${
    open
      ? "border-indigo-300 bg-indigo-50/60 text-slate-900 shadow-xs dark:border-indigo-500/50 dark:bg-indigo-500/10 dark:text-neutral-100"
      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-neutral-700 dark:bg-neutral-800/50 dark:text-neutral-200 dark:hover:border-neutral-600 dark:hover:bg-neutral-800"
  }`;

const switcherIcon = (open: boolean) =>
  `grid size-7 shrink-0 place-items-center rounded-lg transition-colors ${
    open
      ? "bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300"
      : "bg-slate-100 text-slate-500 dark:bg-neutral-700/70 dark:text-neutral-300"
  }`;

const menuPanel =
  "absolute left-0 top-full z-20 mt-2 w-72 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-slate-200/90 bg-white p-1.5 shadow-[0_18px_44px_-16px_rgba(15,23,42,0.35)] ring-1 ring-black/5 animate-[popover-in_160ms_ease-out] origin-top-left motion-reduce:animate-none dark:border-neutral-700 dark:bg-neutral-900 dark:shadow-[0_20px_50px_-18px_rgba(0,0,0,0.7)] dark:ring-white/5";
const menuHeading = "px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400";
const menuItem = "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60";
const menuItemInactive = "text-slate-700 hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-800";
const menuItemActive = "bg-indigo-50 font-medium text-indigo-700 hover:bg-indigo-50 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/15";
const menuCaption = "block truncate text-[11px] font-normal text-slate-400 dark:text-neutral-500";
const menuDivider = "my-1 border-t border-slate-100 dark:border-neutral-800";

/** Application header: brand, context switchers, search, theme toggle, user chip. */
export default function TopBar({
  ctx,
  orgs,
  currentOrg,
  projects,
  currentProject,
  profileActive,
}: Props) {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [projectSwitcherOpen, setProjectSwitcherOpen] = useState(false);
  const [theme, setThemeState] = useState<Theme>(currentTheme);

  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    setThemeState(next);
  };

  return (
    <header className="sticky top-0 z-30 flex h-12 items-center gap-1.5 border-b border-slate-200 bg-white pr-3 text-slate-700 shadow-sm dark:border-neutral-800 dark:bg-neutral-900 dark:text-slate-200">
      <Link
        to={paths.orgs()}
        className="flex items-center gap-2.5 rounded-xl px-3 py-1.5 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 dark:hover:bg-white/5"
        title="Flowistry — all organizations"
      >
        <LogoIcon className="h-7 w-7 text-slate-900 dark:text-white" />
        <span className="hidden text-[15px] font-semibold tracking-tight text-slate-900 sm:block dark:text-white">
          Flowistry
        </span>
      </Link>

      {/* Organization switcher */}
      <div className="relative">
        <button
          type="button"
          onClick={() => {
            setProjectSwitcherOpen(false);
            setSwitcherOpen((o) => !o);
          }}
          aria-haspopup="menu"
          aria-expanded={switcherOpen}
          aria-label={`Organization: ${currentOrg?.name ?? "Select organization"}`}
          className={switcherButton(switcherOpen)}
        >
          <span className={switcherIcon(switcherOpen)}>
            <BuildingIcon aria-hidden="true" className="size-4" />
          </span>
          <span className="hidden min-w-0 flex-col items-start sm:flex">
            <span className="max-w-36 truncate text-[13px] font-medium leading-4">{currentOrg?.name ?? "Select organization"}</span>
            <span className="max-w-36 truncate text-[10px] leading-3 text-slate-400 dark:text-neutral-500">
              {currentOrg?.slug ?? "Organization"}
            </span>
          </span>
          <ChevronDownIcon aria-hidden="true" className={`size-3.5 shrink-0 text-slate-400 transition-transform duration-150 dark:text-neutral-500 ${switcherOpen ? "rotate-180 text-indigo-500 dark:text-indigo-300" : ""}`} />
        </button>

        {switcherOpen && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setSwitcherOpen(false)} aria-hidden="true" />
            <div role="menu" aria-label="Organizations" className={menuPanel}>
              <p className={menuHeading}>Organizations</p>
              {orgs.length === 0 && (
                <p className="px-2.5 py-2 text-xs italic text-slate-500 dark:text-neutral-400">None accessible</p>
              )}
              {orgs.map((org) => {
                const active = currentOrg?.id === org.id;
                return <button
                  key={org.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSwitcherOpen(false);
                    navigate(paths.org(org.slug));
                  }}
                  className={`${menuItem} ${active ? menuItemActive : menuItemInactive}`}
                >
                  <BuildingIcon aria-hidden="true" className="size-4 shrink-0 text-slate-400 dark:text-neutral-500" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{org.name}</span>
                    <span className={`${menuCaption} font-mono`}>{org.slug}</span>
                  </span>
                  {active && <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />}
                </button>;
              })}
              <div className={menuDivider} />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setSwitcherOpen(false);
                  navigate(paths.orgs());
                }}
                className={`${menuItem} ${menuItemInactive}`}
              >
                <GlobeIcon aria-hidden="true" className="size-4 shrink-0 text-slate-400 dark:text-neutral-500" />
                All organizations…
              </button>
            </div>
          </>
        )}
      </div>

      {/* Project switcher — visible inside an organization */}
      {currentOrg !== null && (
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setSwitcherOpen(false);
              setProjectSwitcherOpen((o) => !o);
            }}
            aria-haspopup="menu"
            aria-expanded={projectSwitcherOpen}
            aria-label={`Project: ${currentProject?.name ?? "Select project"}`}
            className={switcherButton(projectSwitcherOpen)}
          >
            <span className={switcherIcon(projectSwitcherOpen)}>
              <FolderIcon aria-hidden="true" className="size-4" />
            </span>
            <span className="hidden min-w-0 flex-col items-start sm:flex">
              <span className={`max-w-36 truncate text-[13px] font-medium leading-4 ${currentProject === null ? "text-slate-400 dark:text-neutral-500" : ""}`}>
                {currentProject?.name ?? "Select project"}
              </span>
              <span className="max-w-36 truncate text-[10px] leading-3 text-slate-400 dark:text-neutral-500">
                {currentProject?.productName ?? "Project"}
              </span>
            </span>
            <ChevronDownIcon aria-hidden="true" className={`size-3.5 shrink-0 text-slate-400 transition-transform duration-150 dark:text-neutral-500 ${projectSwitcherOpen ? "rotate-180 text-indigo-500 dark:text-indigo-300" : ""}`} />
          </button>

          {projectSwitcherOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setProjectSwitcherOpen(false)} aria-hidden="true" />
              <div role="menu" aria-label={`Projects in ${currentOrg.name}`} className={menuPanel}>
                <p className={menuHeading}>Projects in {currentOrg.name}</p>
                {projects.length === 0 && (
                  <p className="px-2.5 py-2 text-xs italic text-slate-500 dark:text-neutral-400">No projects yet</p>
                )}
                {projects.map((project) => {
                  const active = currentProject?.id === project.id;
                  return <button
                    key={project.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProjectSwitcherOpen(false);
                      navigate(paths.project(currentOrg.slug, project.productSlug, project.slug));
                    }}
                    className={`${menuItem} ${active ? menuItemActive : menuItemInactive}`}
                  >
                    <FolderIcon aria-hidden="true" className="size-4 shrink-0 text-slate-400 dark:text-neutral-500" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{project.name}</span>
                      <span className={menuCaption}>{project.productName} ({project.slug})</span>
                    </span>
                    {active && <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />}
                  </button>;
                })}
                <div className={menuDivider} />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProjectSwitcherOpen(false);
                    navigate(paths.org(currentOrg.slug, "projects"));
                  }}
                  className={`${menuItem} ${menuItemInactive}`}
                >
                  <FolderOpenIcon aria-hidden="true" className="size-4 shrink-0 text-slate-400 dark:text-neutral-500" />
                  All projects…
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Search (decorative until M5 board search) */}
      <div className="relative mx-4 hidden max-w-xl flex-1 md:block">
        <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          aria-label="Search (coming soon)"
          placeholder="Search tasks, repos, pipelines…"
          className="h-9 w-full rounded-lg border border-slate-200 bg-slate-100/80 pl-8 pr-3 text-sm text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-500/10 dark:border-white/10 dark:bg-white/10 dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-indigo-400/60 dark:focus:bg-white/15 dark:focus:ring-indigo-400/10"
        />
      </div>

      <div className="ml-auto flex items-center gap-1">
        <button
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
        >
          {theme === "dark" ? <SunIcon className="h-[18px] w-[18px]" /> : <MoonIcon className="h-[18px] w-[18px]" />}
        </button>
        <Link
          to={paths.profile()}
          aria-current={profileActive ? "page" : undefined}
          className={`flex items-center gap-2 rounded-xl px-2 py-1.5 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 dark:hover:bg-white/10 ${
            profileActive ? "bg-slate-100 dark:bg-white/10" : ""
          }`}
          title="Profile"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-500 text-xs font-semibold text-white">
            {initials(ctx.user.name)}
          </span>
          <span className="hidden text-sm lg:block">{ctx.user.name}</span>
        </Link>
      </div>
    </header>
  );
}
