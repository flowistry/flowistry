import NewBoard from "./components/NewBoard.js";
import { grants } from "@flowistry/core";
import { useEffect, useMemo, useState } from "react";
import type { AuthContext, FlowistryClient } from "@flowistry/core";
import { navigate, parseRoute, paths } from "./router.js";
import { useResource } from "./useResource.js";
import AppShell from "./components/layout/AppShell.js";
import { Loading, NotFound } from "./components/ui.js";
import OrgsPage from "./pages/OrgsPage.js";
import OrgOverviewPage from "./pages/OrgOverviewPage.js";
import OrgSectionPage from "./pages/OrgSectionPage.js";
import OrgSettingsPage from "./pages/OrgSettingsPage.js";
import ProjectsPage from "./pages/ProjectsPage.js";
import ProjectPage from "./pages/ProjectPage.js";
import ProfilePage from "./pages/ProfilePage.js";
import GlobalSettingsPage from "./pages/GlobalSettingsPage.js";
import PipelinesPage from "./pages/PipelinesPage.js";
import TicketsPage from "./pages/TicketsPage.js";
import BoardSettingsPage from "./pages/BoardSettingsPage.js";
import ProductPage from "./pages/ProductPage.js";

interface Props {
  client: FlowistryClient;
  ctx: AuthContext;
  path: string;
  onLogout: () => void;
}

/** Authenticated area: resolves the hash route into shell + page. */
export default function Workspace({ client, ctx, path, onLogout }: Props) {
  const route = parseRoute(path);
  const [creatingBoard, setCreatingBoard] = useState<string | null>(null);
  useEffect(() => setCreatingBoard(null), [path]);

  // Root → organization picker (replace, so Back doesn't ping-pong).
  useEffect(() => {
    if (path === "/") navigate(paths.orgs(), { replace: true });
  }, [path]);

  // Switcher list + the org/project addressed by the route.
  const orgsList = useResource(() => client.listOrgs(), []);
  const orgs = orgsList.data?.items ?? [];

  const orgSlug = route.kind === "org" || route.kind === "project" || route.kind === "product" ? route.org : null;
  const orgResource = useResource(
    orgSlug === null ? async () => null : () => client.getOrg(orgSlug),
    [orgSlug],
  );

  // A product groups the org's projects; project URLs always name it.
  const productSlug = route.kind === "product" || route.kind === "project" ? route.product ?? null : null;
  const productsResource = useResource(
    orgSlug === null ? async () => null : () => client.products(orgSlug).list(),
    [orgSlug],
  );
  const product = productSlug === null
    ? null
    : (productsResource.data?.items.find(entry => entry.slug === productSlug || entry.id === productSlug) ?? null);

  const projectSlug = route.kind === "project" ? route.project : null;
  const projectResource = useResource(
    orgSlug === null || projectSlug === null || route.kind !== "project"
      ? async () => null
      : route.product === undefined
        ? () => client.getProject(orgSlug, projectSlug)
        : () => client.products(orgSlug).getProject(route.product!, projectSlug),
    [orgSlug, projectSlug, route.kind === "project" ? route.product : null],
  );

  // Boards listed in the project sidebar; pages announce board CRUD via a window event so it stays fresh.
  const boardProjectId = route.kind === "project" && projectResource.data != null ? projectResource.data.id : null;
  const boardsOrg = route.kind === "project" ? route.org : null;
  const boardsResource = useResource(
    boardProjectId === null || boardsOrg === null
      ? async () => []
      : () => client.boards(boardsOrg, boardProjectId).list(),
    [client, boardsOrg, boardProjectId],
  );
  useEffect(() => {
    const refresh = () => boardsResource.reload();
    window.addEventListener("flowistry:boards-changed", refresh);
    return () => window.removeEventListener("flowistry:boards-changed", refresh);
  }, [boardsResource.reload]);

  // Lightweight latest-run status shown beside Pipelines / Run logs in the sidebar.
  const statusOrg = route.kind === "project" ? route.org : null;
  const statusProjectId = route.kind === "project" && projectResource.data != null ? projectResource.data.id : null;
  const runStatusResource = useResource(
    statusOrg === null || statusProjectId === null
      ? async () => []
      : () => client.pipelines(statusOrg, statusProjectId).list(),
    [client, statusOrg, statusProjectId],
  );
  useEffect(() => {
    const refresh = () => runStatusResource.reload();
    window.addEventListener("flowistry:runs-changed", refresh);
    return () => window.removeEventListener("flowistry:runs-changed", refresh);
  }, [runStatusResource.reload]);
  const runStatus = useMemo(() => {
    let active = 0;
    let failed = 0;
    for (const pipeline of runStatusResource.data ?? []) {
      const status = pipeline.latestRun?.status;
      if (status === "queued" || status === "running") active += 1;
      else if (status === "failed" || status === "interrupted") failed += 1;
    }
    return { active, failed };
  }, [runStatusResource.data]);
  useEffect(() => {
    if (statusProjectId === null || runStatusResource.data === undefined) return;
    const timer = window.setTimeout(runStatusResource.reload, runStatus.active > 0 ? 4000 : 15000);
    return () => window.clearTimeout(timer);
  }, [runStatus.active, runStatusResource.data, runStatusResource.reload, statusProjectId]);

  // Old `/o/:org/p/:project` links still work: once the project is known, move to its product URL.
  useEffect(() => {
    if (route.kind !== "project" || route.product !== undefined || projectResource.data == null) return;
    const found = projectResource.data;
    let target: string;
    if (route.pipelineId !== undefined) {
      target = route.runId !== undefined
        ? route.runTab === "flow"
          ? paths.pipelineRunFlow(route.org, found.productSlug, found.slug, route.pipelineId, route.runId)
          : route.runTab === "log"
            ? paths.pipelineRunLog(route.org, found.productSlug, found.slug, route.pipelineId, route.runId)
            : paths.pipelineRun(route.org, found.productSlug, found.slug, route.pipelineId, route.runId)
        : route.pipelineTab === "runs"
          ? paths.pipelineRuns(route.org, found.productSlug, found.slug, route.pipelineId)
          : route.pipelineTab === "settings"
            ? paths.pipelineSettings(route.org, found.productSlug, found.slug, route.pipelineId)
            : paths.pipeline(route.org, found.productSlug, found.slug, route.pipelineId);
    } else if (route.section === "reviews" && route.reviewId)
      target = paths.project(route.org, found.productSlug, found.slug, "reviews") + "/" + encodeURIComponent(route.reviewId);
    else target = route.section === "repos" && route.repositoryId !== undefined
      ? paths.repository(route.org, found.productSlug, found.slug, route.repositoryId)
      : paths.project(route.org, found.productSlug, found.slug, route.section);
    navigate(target, { replace: true });
  }, [route, projectResource.data]);

  // Header project switcher list, scoped to the current product when there is one.
  const projectsList = useResource(
    orgSlug === null
      ? async () => null
      : productSlug === null
        ? () => client.listProjects(orgSlug)
        : () => client.products(orgSlug).projects(productSlug),
    [orgSlug, productSlug],
  );

  const renderPage = () => {
    switch (route.kind) {
      case "orgs":
        return (
          <OrgsPage
            client={client}
            orgs={orgs}
            error={orgsList.error}
            loading={orgsList.data === undefined}
            onCreated={orgsList.reload}
          />
        );
      case "profile":
        return <ProfilePage ctx={ctx} />;
      case "settings":
        return <GlobalSettingsPage client={client} ctx={ctx} />;
      case "product": {
        if (orgResource.data === undefined && orgResource.error === null) return <Loading />;
        if (productsResource.data === undefined && productsResource.error === null) return <Loading />;
        const org = orgResource.data;
        if (org === undefined || org === null) {
          return <NotFound what={`Organization “${route.org}” does not exist or you don't have access.`} backTo={paths.orgs()} />;
        }
        if (product === null) {
          return <NotFound what={`Product “${route.product}” does not exist in ${org.name} (or you lack access).`} backTo={paths.org(org.slug, "projects")} />;
        }
        return <ProductPage client={client} ctx={ctx} org={org} product={product} />;
      }
      case "org":
      case "project": {
        if (orgResource.data === undefined && orgResource.error === null) return <Loading />;
        const org = orgResource.data;
        if (org === undefined || org === null) {
          return (
            <NotFound
              what={`Organization “${orgSlug}” does not exist or you don't have access.`}
              backTo={paths.orgs()}
            />
          );
        }
        if (route.kind === "org") {
          switch (route.section) {
            case "overview":
              return <OrgOverviewPage client={client} org={org} />;
            case "projects":
              return <ProjectsPage client={client} org={org} onCreated={projectsList.reload} />;
            case "settings":
              return (
                <OrgSettingsPage
                  key={org.id}
                  client={client}
                  ctx={ctx}
                  org={org}
                  onSaved={() => {
                    orgResource.reload();
                    orgsList.reload();
                  }}
                  onDeleted={() => {
                    // Revalidate cached lists (switcher + picker) before returning.
                    orgsList.reload();
                    navigate(paths.orgs());
                  }}
                />
              );
            default:
              return <OrgSectionPage org={org} section={route.section} />;
          }
        }
        if (route.kind === "project" && projectResource.data === undefined && projectResource.error === null) return <Loading />;
        const project = projectResource.data;
        if (project === undefined || project === null) {
          if (projectResource.error === null && route.product === undefined) return <Loading />;
          const reason = projectResource.error ?? `Project “${projectSlug}” does not exist in ${org.name} (or you lack access).`;
          return <NotFound what={reason} backTo={paths.org(org.slug, "projects")} />;
        }
        if (route.product === undefined) return <Loading />;
        if (route.section === "pipelines") {
          if ((org.slug !== route.org && org.id !== route.org) || project.orgId !== org.id ||
              (project.slug !== route.project && project.id !== route.project)) return <Loading />;
          return <PipelinesPage key={`${project.id}:${route.pipelineId ?? "list"}:${route.pipelineTab ?? "detail"}:${route.runId ?? ""}:${route.runTab ?? ""}`}
            client={client} ctx={ctx} org={org} project={project} pipelineId={route.pipelineId}
            tab={route.pipelineTab ?? "flow"} runId={route.runId} runTab={route.runTab} />;
        }
        if (route.section === "boards") {
          if ((org.slug !== route.org && org.id !== route.org) || project.orgId !== org.id ||
              (project.slug !== route.project && project.id !== route.project)) return <Loading />;
          if (route.boardSettings && route.boardId !== undefined)
            return <BoardSettingsPage key={`${project.id}:${route.boardId}:settings`}
              client={client} ctx={ctx} org={org} project={project} boardId={route.boardId} />;
          return <TicketsPage key={`${project.id}:${route.boardId ?? "index"}:${route.ticketNumber ?? "none"}`}
            client={client} ctx={ctx} org={org} project={project} boardId={route.boardId} ticketNumber={route.ticketNumber} />;
        }
        return <ProjectPage key={`${project.id}:${route.section}:${route.repositoryId ?? ""}`} client={client} ctx={ctx} org={org} project={project}
          section={route.section} repositoryId={route.repositoryId} reviewId={route.reviewId} />;
      }
    }
  };

  // Sidebar context follows the deepest resolved entity.
  const sidebar =
    route.kind === "profile"
      ? ({ kind: "profile", userName: ctx.user.name } as const)
      : route.kind === "project" && orgResource.data != null && projectResource.data != null
        ? ({ kind: "project", org: orgResource.data, project: projectResource.data,
            projects: projectsList.data?.items ?? [], products: productsResource.data?.items ?? [],
            newBoard: grants(ctx.permissions, "project:write") ? () => setCreatingBoard(boardProjectId) : undefined } as const)
        : route.kind === "product" && orgResource.data != null && product !== null
          ? ({ kind: "product", org: orgResource.data, product,
            products: productsResource.data?.items ?? [], projects: projectsList.data?.items ?? [] } as const)
          : route.kind === "org" && orgResource.data != null
            ? ({ kind: "org", org: orgResource.data } as const)
            : ({ kind: "global" } as const);
  const active =
    route.kind === "orgs"
      ? "orgs"
      : route.kind === "settings"
        ? "settings"
        : route.kind === "profile"
          ? "overview"
          : route.kind === "product"
            ? "overview"
            : route.section;

  return (
    <AppShell
      ctx={ctx}
      orgs={orgs}
      currentOrg={orgResource.data ?? null}
      projects={projectsList.data?.items ?? []}
      currentProject={route.kind === "project" ? (projectResource.data ?? null) : null}
      sidebar={sidebar}
      active={active}
      boards={boardsResource.data ?? []}
      activeBoardId={route.kind === "project" && route.section === "boards" ? route.boardId : undefined}
      runStatus={runStatus}
      onLogout={onLogout}
    >
      {renderPage()}
      {sidebar.kind === "project" && sidebar.newBoard && creatingBoard === sidebar.project.id &&
        <NewBoard api={client.boards(sidebar.org.slug, sidebar.project.id)} close={() => setCreatingBoard(null)}
          created={id => {
            setCreatingBoard(null); boardsResource.reload();
            navigate(paths.board(sidebar.org.slug, sidebar.project.productSlug, sidebar.project.slug, id));
          }} />}
    </AppShell>
  );
}
