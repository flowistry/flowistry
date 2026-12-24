import type { ReactNode } from "react";
import type { AuthContext, Board, Organization, Project } from "@flowistry/core";
import TopBar from "./TopBar.js";
import Sidebar, { type SidebarContext, type SidebarRunStatus } from "./Sidebar.js";

interface Props {
  ctx: AuthContext;
  orgs: Organization[];
  currentOrg: Organization | null;
  projects: Project[];
  currentProject: Project | null;
  sidebar: SidebarContext;
  active: string;
  boards: Board[];
  activeBoardId?: string | undefined;
  runStatus?: SidebarRunStatus | undefined;
  onLogout: () => void;
  children: ReactNode;
}

/** The Azure-DevOps-style frame: dark header, left sidebar, content well. */
export default function AppShell({
  ctx,
  orgs,
  currentOrg,
  projects,
  currentProject,
  sidebar,
  active,
  boards,
  activeBoardId,
  runStatus,
  onLogout,
  children,
}: Props) {
  return (
    <div className="flex min-h-screen flex-col bg-slate-100 font-sans text-slate-800 dark:bg-neutral-950 dark:text-neutral-200">
      <TopBar
        ctx={ctx}
        orgs={orgs}
        currentOrg={currentOrg}
        projects={projects}
        currentProject={currentProject}
        profileActive={sidebar.kind === "profile"}
      />
      <div className="flex min-h-0 flex-1">
        <Sidebar context={sidebar} active={active} boards={boards} activeBoardId={activeBoardId}
          userName={ctx.user.name} runStatus={runStatus} onLogout={onLogout} />
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
