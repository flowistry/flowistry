import { useState } from "react";
import type { AuthContext, Organization, Project } from "@flowistry/core";
import { navigate, paths } from "../../router.js";
import Link from "../Link.js";
import { currentTheme, setTheme, type Theme } from "../../theme.js";
import {
  BuildingIcon,
  ChevronDownIcon,
  FolderIcon,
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

/** Dark application header: brand, switchers, search, theme toggle, user chip. */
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
    <header className="sticky top-0 z-30 flex h-12 items-center gap-1 border-b border-slate-200 bg-white pr-3 text-slate-700 shadow-sm dark:border-neutral-800 dark:bg-neutral-900 dark:text-slate-200">
      <Link
        to={paths.orgs()}
        className="flex items-center gap-2.5 rounded-md px-3 py-1.5 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 dark:hover:bg-white/5"
        title="Flowistry — all organizations"
      >
        <LogoIcon className="h-7 w-7 text-slate-900 dark:text-white" />
        <span className="hidden text-[15px] font-semibold tracking-tight text-slate-900 sm:block dark:text-white">
          Flowistry
        </span>
      </Link>

      {/* Organization switcher */}
      <div className="relative ml-1 border-l border-slate-200 pl-2 dark:border-white/10">
        <button
          onClick={() => {
            setProjectSwitcherOpen(false);
            setSwitcherOpen((o) => !o);
          }}
          aria-haspopup="menu"
          aria-expanded={switcherOpen}
          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 dark:text-slate-200 dark:hover:bg-white/10"
        >
          <BuildingIcon className="h-4 w-4 text-slate-400" />
          <span className="sr-only sm:not-sr-only sm:max-w-40 sm:truncate">{currentOrg?.name ?? "Select organization"}</span>
          <ChevronDownIcon className="h-3.5 w-3.5 text-slate-400" />
        </button>

        {switcherOpen && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setSwitcherOpen(false)} aria-hidden="true" />
            <div
              role="menu"
              className="absolute left-0 top-10 z-20 w-64 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-xl dark:border-neutral-700 dark:bg-neutral-800"
            >
              <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
                Organizations
              </p>
              {orgs.length === 0 && (
                <p className="px-3 py-2 text-sm text-slate-500 dark:text-neutral-400">None accessible</p>
              )}
              {orgs.map((org) => (
                <button
                  key={org.id}
                  role="menuitem"
                  onClick={() => {
                    setSwitcherOpen(false);
                    navigate(paths.org(org.slug));
                  }}
                  className={`block w-full cursor-pointer px-3 py-2 text-left text-sm transition-colors hover:bg-slate-50 dark:hover:bg-neutral-700 ${
                    currentOrg?.id === org.id
                      ? "bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                      : "text-slate-700 dark:text-neutral-200"
                  }`}
                >
                  {org.name}
                  <span className="ml-2 font-mono text-xs text-slate-400 dark:text-neutral-500">{org.slug}</span>
                </button>
              ))}
              <div className="mt-1 border-t border-slate-100 dark:border-neutral-700">
                <button
                  role="menuitem"
                  onClick={() => {
                    setSwitcherOpen(false);
                    navigate(paths.orgs());
                  }}
                  className="block w-full cursor-pointer px-3 py-2 text-left text-sm text-slate-600 hover:bg-slate-50 dark:text-neutral-300 dark:hover:bg-neutral-700"
                >
                  All organizations…
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Project switcher — visible inside an organization */}
      {currentOrg !== null && (
        <div className="relative border-l border-slate-200 pl-2 dark:border-white/10">
          <button
            onClick={() => {
              setSwitcherOpen(false);
              setProjectSwitcherOpen((o) => !o);
            }}
            aria-haspopup="menu"
            aria-expanded={projectSwitcherOpen}
            className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 dark:text-slate-200 dark:hover:bg-white/10"
          >
            <FolderIcon className="h-4 w-4 text-slate-400" />
            <span className={`sr-only sm:not-sr-only sm:max-w-40 sm:truncate ${currentProject === null ? "text-slate-400" : ""}`}>
              {currentProject?.name ?? "Select project"}
            </span>
            <ChevronDownIcon className="h-3.5 w-3.5 text-slate-400" />
          </button>

          {projectSwitcherOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setProjectSwitcherOpen(false)} aria-hidden="true" />
              <div
                role="menu"
                className="absolute left-0 top-10 z-20 w-64 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-xl dark:border-neutral-700 dark:bg-neutral-800"
              >
                <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
                  Projects in {currentOrg.name}
                </p>
                {projects.length === 0 && (
                  <p className="px-3 py-2 text-sm text-slate-500 dark:text-neutral-400">No projects yet</p>
                )}
                {projects.map((project) => (
                  <button
                    key={project.id}
                    role="menuitem"
                    onClick={() => {
                      setProjectSwitcherOpen(false);
                      navigate(paths.project(currentOrg.slug, project.productSlug, project.slug));
                    }}
                    className={`block w-full cursor-pointer px-3 py-2 text-left text-sm transition-colors hover:bg-slate-50 dark:hover:bg-neutral-700 ${
                      currentProject?.id === project.id
                        ? "bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                        : "text-slate-700 dark:text-neutral-200"
                    }`}
                  >
                    {project.name}
                    <span className="ml-2 text-xs text-slate-400 dark:text-neutral-500">{project.productName} · {project.slug}</span>
                  </button>
                ))}
                <div className="mt-1 border-t border-slate-100 dark:border-neutral-700">
                  <button
                    role="menuitem"
                    onClick={() => {
                      setProjectSwitcherOpen(false);
                      navigate(paths.org(currentOrg.slug, "projects"));
                    }}
                    className="block w-full cursor-pointer px-3 py-2 text-left text-sm text-slate-600 hover:bg-slate-50 dark:text-neutral-300 dark:hover:bg-neutral-700"
                  >
                    All projects…
                  </button>
                </div>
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
          className="h-8 w-full rounded-md border border-slate-200 bg-slate-100 pl-8 pr-3 text-sm text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white dark:border-white/10 dark:bg-white/10 dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-indigo-400/60 dark:focus:bg-white/15"
        />
      </div>

      <div className="ml-auto flex items-center gap-1">
        <button
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
        >
          {theme === "dark" ? <SunIcon className="h-[18px] w-[18px]" /> : <MoonIcon className="h-[18px] w-[18px]" />}
        </button>
        <Link
          to={paths.profile()}
          aria-current={profileActive ? "page" : undefined}
          className={`flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 dark:hover:bg-white/10 ${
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
