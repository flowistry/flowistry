import ReviewsPage from "./ReviewsPage.js";
import { GitPullRequestIcon, type LucideIcon } from "lucide-react";
import type { AuthContext, FlowistryClient, Organization, Project } from "@flowistry/core";
import { useResource } from "../useResource.js";
import PipelineTable from "../components/PipelineTable.js";
import Alert from "../components/Alert.js";
import { btnSecondary, Loading } from "../components/ui.js";
import { paths, type ProjectSection } from "../router.js";
import Link from "../components/Link.js";
import PageHeader from "../components/PageHeader.js";
import EmptyState from "../components/EmptyState.js";
import ProjectSettingsPage from "./ProjectSettingsPage.js";
import MemoryPage from "./MemoryPage.js";
import PromptLibraryPage from "./PromptLibraryPage.js";
import RunLogsPage from "./RunLogsPage.js";
import RepositoriesPage from "./RepositoriesPage.js";
import {
  ActivityIcon,
  BoardsIcon,
  BookOpenIcon,
  HomeIcon,
  PipelineIcon,
  RepoIcon,
  FileTextIcon,
  FolderIcon,
  SettingsIcon,
} from "../components/icons.js";

const SECTION_META: Record<Exclude<ProjectSection, "pipelines">, { label: string; icon: LucideIcon; blurb: string }> = {
  overview: { label: "Overview", icon: HomeIcon, blurb: "" },
  boards: {
    label: "Boards",
    icon: BoardsIcon,
    blurb: "Kanban boards with per-board statuses and types — open Boards to track work items.",
  },
  logs: {
    label: "Run logs",
    icon: ActivityIcon,
    blurb: "Logs written by pipeline runs and Log nodes.",
  },
  memory: {
    label: "Memory",
    icon: BookOpenIcon,
    blurb: "Project facts and pages pipelines ask for by key.",
  },
  prompts: {
    label: "Prompt Library",
    icon: FileTextIcon,
    blurb: "Reusable prompt templates for LLM Call, Agent and template fields.",
  },
  reviews: { label: "Code reviews", icon: GitPullRequestIcon, blurb: "Review and merge ticket changes." },
  repos: {
    label: "Repos",
    icon: RepoIcon,
    blurb: "Git repositories attached to this project land with the repo registry.",
  },
  settings: {
    label: "Settings",
    icon: SettingsIcon,
    blurb: "Project name, description, boards and board columns.",
  },
};

interface Props {
  org: Organization;
  project: Project;
  section: Exclude<ProjectSection, "pipelines">;
  client: FlowistryClient;
  ctx: AuthContext;
  repositoryId?: string | undefined;
  reviewId?: string | undefined;
}

/** Project hub with saved pipelines and navigation to project sections. */
export default function ProjectPage({ client, ctx, org, project, section, repositoryId, reviewId }: Props) {
  const meta = SECTION_META[section];
  const crumbs = [
    { label: "Organizations", to: paths.orgs() },
    { label: org.name, to: paths.org(org.slug) },
    { label: "Products", to: paths.org(org.slug, "projects") },
    { label: project.productName, to: paths.product(org.slug, project.productSlug) },
    { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) },
    ...(section === "overview" ? [] : [{ label: meta.label }]),
  ];

  if (section === "settings")
    return <ProjectSettingsPage client={client} ctx={ctx} org={org} project={project} />;

  if (section === "memory")
    return <MemoryPage client={client} ctx={ctx} org={org} project={project} />;

  if (section === "prompts")
    return <PromptLibraryPage client={client} ctx={ctx} org={org} project={project} />;

  if (section === "logs")
    return <RunLogsPage client={client} ctx={ctx} org={org} project={project} />;

  if (section === "reviews")
    return <ReviewsPage client={client} ctx={ctx} org={org} project={project} reviewId={reviewId} />;

  if (section === "repos")
    return <RepositoriesPage client={client} ctx={ctx} org={org} project={project} repositoryId={repositoryId} />;

  if (section !== "overview") {
    return (
      <>
        <PageHeader icon={meta.icon} crumbs={crumbs} title={meta.label} badge="Project" subtitle={`${project.productName} — ${org.name}`} />
        <div className="px-4 py-6 sm:px-8">
          <EmptyState icon={meta.icon} title={`${meta.label} is empty`} description={meta.blurb} />
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        crumbs={crumbs}
        title={project.name}
        badge="Project"
        icon={FolderIcon}
        subtitle={`${project.productName} — ${org.name}`}
      />
      <div className="grid items-start gap-5 px-4 py-6 sm:px-8 lg:grid-cols-3">
        <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <h2 className="text-lg font-semibold">Project details</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-neutral-300">
            {project.description ?? "No project description yet."}
          </p>
          <dl className="mt-5 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-neutral-400">Slug</dt>
              <dd className="rounded bg-slate-100 dark:bg-neutral-800 px-2 py-0.5 font-mono text-xs text-slate-600 dark:text-neutral-300">{project.slug}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500 dark:text-neutral-400">Product</dt>
              <dd className="min-w-0">
                <Link to={paths.product(org.slug, project.productSlug)} className="block truncate text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
                  {project.productName}
                </Link>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-slate-500 dark:text-neutral-400">Organization</dt>
              <dd className="min-w-0">
                <Link to={paths.org(org.slug)} className="block truncate text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
                  {org.name}
                </Link>
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-neutral-400">Created</dt>
              <dd className="text-slate-700 dark:text-neutral-300">
                {new Date(project.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
              </dd>
            </div>
          </dl>
        </section>

        <ProjectPipelines key={project.id} client={client} org={org} project={project} />
      </div>
    </>
  );
}

function ProjectPipelines({ client, org, project }: Omit<Props, "section" | "ctx">) {
  const { data, error } = useResource(() => client.pipelines(org.slug, project.id).list(), [project.id]);
  return <section className="min-w-0 self-start rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-2 dark:border-neutral-800 dark:bg-neutral-900">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5 dark:border-neutral-800">
      <div><h2 className="text-lg font-semibold">Project pipelines</h2>
        <p className="text-sm text-slate-500 dark:text-neutral-400">Open a workflow to edit its graph or inspect a run.</p></div>
      <Link to={paths.project(org.slug, project.productSlug, project.slug, "pipelines")} className={btnSecondary}>View all</Link>
    </div>
    {error ? <Alert variant="error">{error}</Alert> : !data ? <Loading /> :
      data.length ? <div className="px-5 pb-3 pt-1"><PipelineTable compact items={data.slice(0, 5)} openPath={id => paths.pipeline(org.slug, project.productSlug, project.slug, id)} /></div> :
      <div className="p-4"><EmptyState icon={PipelineIcon} title="No pipelines yet" description="Open Pipelines to create this project's first workflow." /></div>}
  </section>;
}
