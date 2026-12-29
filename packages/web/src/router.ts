import { useSyncExternalStore } from "react";

/**
 * Minimal client-side router on the History API — clean URLs like
 * `/o/{org}/p/{project}/{section}` (no hash). Deep links work because both
 * vite dev and nginx fall back to index.html for unknown paths.
 */

const listeners = new Set<() => void>();

function notify(): void {
  for (const l of [...listeners]) l();
}

// Back/forward buttons must re-render subscribers too.
window.addEventListener("popstate", notify);

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function currentPath(): string {
  return window.location.pathname;
}

export function navigate(path: string, { replace = false } = {}): void {
  if (replace) window.history.replaceState(null, "", path);
  else window.history.pushState(null, "", path);
  notify();
}

/** Re-renders the caller whenever the URL path changes. */
export function usePath(): string {
  return useSyncExternalStore(subscribe, currentPath);
}

// ---------- Route model ----------

export const ORG_SECTIONS = ["overview", "projects", "members", "settings"] as const;
export type OrgSection = (typeof ORG_SECTIONS)[number];

export const PROJECT_SECTIONS = ["overview", "boards", "repos", "reviews", "pipelines", "logs", "memory", "prompts", "settings"] as const;
export type ProjectSection = (typeof PROJECT_SECTIONS)[number];

/** Tabs inside one pipeline's mini-workspace. */
export const PIPELINE_TABS = ["flow", "runs", "settings"] as const;
export type PipelineTab = (typeof PIPELINE_TABS)[number];

/** Pages inside one run's mini-workspace. */
export const RUN_TABS = ["overview", "flow", "log"] as const;
export type RunTab = (typeof RUN_TABS)[number];

export type Route =
  | { kind: "orgs" }
  | { kind: "profile" }
  | { kind: "settings" }
  | { kind: "org"; org: string; section: OrgSection }
  | { kind: "product"; org: string; product: string }
  | { kind: "project"; org: string; project: string; section: ProjectSection; product?: string; pipelineId?: string; pipelineTab?: PipelineTab; runId?: string; runTab?: RunTab; ticketNumber?: number; boardId?: string; boardSettings?: boolean; repositoryId?: string; reviewId?: string };

export function parseRoute(path: string): Route {
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "me") return { kind: "profile" };
  if (parts[0] === "settings" && parts.length === 1) return { kind: "settings" };
  if (parts[0] === "o" && parts[1] !== undefined) {
    const org = parts[1];
    if (parts[2] === undefined) return { kind: "org", org, section: "overview" };
    if (parts[3] === undefined && (ORG_SECTIONS as readonly string[]).includes(parts[2])) {
      return { kind: "org", org, section: parts[2] as OrgSection };
    }
    if (parts[2] === "pr" && parts[3] !== undefined) {
      const product = parts[3];
      if (parts[4] === undefined) return { kind: "product", org, product };
      // /o/:org/pr/:product/p/:project/…
      if (parts[4] === "p" && parts[5] !== undefined) {
        const section = parts[6] ?? "overview";
        const rest = parts.slice(7);
        if (section === "pipelines" && rest[0] !== undefined) {
          const pipelineId = rest[0];
          if (rest.length === 1) return { kind: "project", org, product, project: parts[5], section, pipelineId, pipelineTab: "flow" };
          if (rest.length === 2 && rest[1] === "edit") return { kind: "project", org, product, project: parts[5], section, pipelineId, pipelineTab: "flow" };
          if (rest.length === 2 && rest[1] === "runs") return { kind: "project", org, product, project: parts[5], section, pipelineId, pipelineTab: "runs" };
          if (rest.length === 2 && rest[1] === "settings") return { kind: "project", org, product, project: parts[5], section, pipelineId, pipelineTab: "settings" };
          if (rest.length === 3 && rest[1] === "runs" && rest[2] !== undefined)
            return { kind: "project", org, product, project: parts[5], section, pipelineId, runId: rest[2], runTab: "overview" };
          if (rest.length === 4 && rest[1] === "runs" && rest[2] !== undefined && (RUN_TABS as readonly string[]).includes(rest[3] ?? ""))
            return { kind: "project", org, product, project: parts[5], section, pipelineId, runId: rest[2], runTab: rest[3] as RunTab };
        }
        if (section === "boards") {
          if (rest.length === 1 && rest[0] !== undefined && /^\d+$/.test(rest[0]))
            return { kind: "project", org, product, project: parts[5], section, ticketNumber: Number(rest[0]) };
          if (rest.length === 1 && rest[0] !== undefined)
            return { kind: "project", org, product, project: parts[5], section, boardId: rest[0] };
          if (rest.length === 2 && rest[0] !== undefined && rest[1] === "settings")
            return { kind: "project", org, product, project: parts[5], section, boardId: rest[0], boardSettings: true };
        }
        if (section === "reviews" && rest.length === 1 && rest[0])
          return { kind: "project", org, product, project: parts[5], section, reviewId: rest[0] };
        if (section === "repos" && rest.length === 1 && rest[0] !== undefined)
          return { kind: "project", org, product, project: parts[5], section, repositoryId: rest[0] };
        if ((PROJECT_SECTIONS as readonly string[]).includes(section))
          return { kind: "project", org, product, project: parts[5], section: section as ProjectSection };
      }
    }
    if (parts[2] === "p" && parts[3] !== undefined) {
      // Legacy project URL without a product: the app redirects once it finds the product.
      const section = parts[4] ?? "overview";
      if (section === "pipelines" && parts[5]) {
        if (parts.length === 6) return { kind: "project", org, project: parts[3], section, pipelineId: parts[5], pipelineTab: "flow" };
        // "/edit" is the old editor link; the Flow tab replaced it.
        if (parts.length === 7 && parts[6] === "edit") return { kind: "project", org, project: parts[3], section, pipelineId: parts[5], pipelineTab: "flow" };
        if (parts.length === 7 && parts[6] === "runs") return { kind: "project", org, project: parts[3], section, pipelineId: parts[5], pipelineTab: "runs" };
        if (parts.length === 7 && parts[6] === "settings") return { kind: "project", org, project: parts[3], section, pipelineId: parts[5], pipelineTab: "settings" };
        if (parts.length === 8 && parts[6] === "runs" && parts[7]) {
          return { kind: "project", org, project: parts[3], section, pipelineId: parts[5], runId: parts[7], runTab: "overview" };
        }
        if (parts.length === 9 && parts[6] === "runs" && parts[7] && (RUN_TABS as readonly string[]).includes(parts[8] ?? "")) {
          return { kind: "project", org, project: parts[3], section, pipelineId: parts[5], runId: parts[7], runTab: parts[8] as RunTab };
        }
      }
      if (section === "boards") {
        const rest = parts.slice(5);
        if (rest.length === 1 && rest[0] !== undefined && /^\d+$/.test(rest[0]))
          return { kind: "project", org, project: parts[3], section, ticketNumber: Number(rest[0]) };
        if (rest.length === 1 && rest[0] !== undefined)
          return { kind: "project", org, project: parts[3], section, boardId: rest[0] };
        if (rest.length === 2 && rest[0] !== undefined && rest[1] === "settings")
          return { kind: "project", org, project: parts[3], section, boardId: rest[0], boardSettings: true };
      }
      if (section === "reviews" && parts.length === 6 && parts[5])
        return { kind: "project", org, project: parts[3], section, reviewId: parts[5] };
      if (section === "repos" && parts.length === 6 && parts[5] !== undefined) {
        return { kind: "project", org, project: parts[3], section, repositoryId: parts[5] };
      }
      if ((PROJECT_SECTIONS as readonly string[]).includes(section)) {
        return { kind: "project", org, project: parts[3], section: section as ProjectSection };
      }
    }
  }
  return { kind: "orgs" };
}

// ---------- Path builders ----------

export const paths = {
  orgs: () => "/orgs",
  profile: () => "/me",
  settings: () => "/settings",
  pipeline: (org: string, product: string, project: string, id: string) =>
    `${paths.project(org, product, project, "pipelines")}/${encodeURIComponent(id)}`,
  pipelineRuns: (org: string, product: string, project: string, id: string) =>
    `${paths.pipeline(org, product, project, id)}/runs`,
  pipelineSettings: (org: string, product: string, project: string, id: string) =>
    `${paths.pipeline(org, product, project, id)}/settings`,
  pipelineRun: (org: string, product: string, project: string, id: string, runId: string) =>
    `${paths.pipeline(org, product, project, id)}/runs/${encodeURIComponent(runId)}`,
  pipelineRunFlow: (org: string, product: string, project: string, id: string, runId: string) =>
    `${paths.pipelineRun(org, product, project, id, runId)}/flow`,
  pipelineRunLog: (org: string, product: string, project: string, id: string, runId: string) =>
    `${paths.pipelineRun(org, product, project, id, runId)}/log`,
  runLogs: (org: string, product: string, project: string) =>
    paths.project(org, product, project, "logs"),
  boards: (org: string, product: string, project: string) =>
    paths.project(org, product, project, "boards"),
  board: (org: string, product: string, project: string, boardId: string) =>
    `${paths.boards(org, product, project)}/${encodeURIComponent(boardId)}`,
  boardSettings: (org: string, product: string, project: string, boardId: string) =>
    `${paths.board(org, product, project, boardId)}/settings`,
  ticket: (org: string, product: string, project: string, number: number) =>
    `${paths.boards(org, product, project)}/${number}`,
  org: (org: string, section: OrgSection = "overview") =>
    section === "overview" ? `/o/${encodeURIComponent(org)}` : `/o/${encodeURIComponent(org)}/${section}`,
  product: (org: string, product: string) =>
    `/o/${encodeURIComponent(org)}/pr/${encodeURIComponent(product)}`,
  project: (org: string, product: string, project: string, section: ProjectSection = "overview") =>
    `/o/${encodeURIComponent(org)}/pr/${encodeURIComponent(product)}/p/${encodeURIComponent(project)}${section === "overview" ? "" : `/${section}`}`,
  repository: (org: string, product: string, project: string, repositoryId: string) =>
    `${paths.project(org, product, project, "repos")}/${encodeURIComponent(repositoryId)}`,
  repositoryManage: (org: string, product: string, project: string) =>
    `${paths.project(org, product, project, "repos")}/manage`,
};
