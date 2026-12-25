import MarkdownEditor from "../components/MarkdownEditor.js";
import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { grants, type AuthContext, type FlowistryClient, type Organization, type Product, type Project } from "@flowistry/core";
import { navigate, paths } from "../router.js";
import { useResource } from "../useResource.js";
import Alert from "../components/Alert.js";
import PageHeader from "../components/PageHeader.js";
import EmptyState from "../components/EmptyState.js";
import { ChevronRightIcon, FolderIcon, PackageIcon, PlusIcon, TrashIcon } from "../components/icons.js";
import { apiErrorMessage, btnDangerSolid, btnPrimary, btnSecondary, inputCls, Loading } from "../components/ui.js";
import Modal from "../components/Modal.js";
import { slugify } from "./OrgsPage.js";

interface Props {
  client: FlowistryClient; ctx: AuthContext; org: Organization; product: Product;
}

/**
 * A product's page: the projects that make it up (`frontend`, `backend`, …), with creation scoped
 * to this product. Project slugs are unique here, so two products can each own a `web` project.
 */
export default function ProductPage({ client, ctx, org, product }: Props) {
  const canWrite = grants(ctx.permissions, "project:write");
  const api = useMemo(() => client.products(org.slug), [client, org.slug]);
  const list = useResource(() => api.projects(product.slug), [api, product.slug]);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const projects = list.data?.items ?? [];

  async function remove() {
    setBusy(true); setError("");
    try { await api.remove(product.slug); navigate(paths.org(org.slug, "projects")); }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  return <>
    <PageHeader icon={PackageIcon}
      crumbs={[
        { label: "Organizations", to: paths.orgs() },
        { label: org.name, to: paths.org(org.slug) },
        { label: "Products", to: paths.org(org.slug, "projects") },
        { label: product.name },
      ]}
      title={product.name}
      badge="Product"
      subtitle={`${product.description ? `${product.description} — ` : ""}${org.name}, ${product.projectCount} project${product.projectCount === 1 ? "" : "s"}`}
      actions={canWrite ? <>
        <button className={btnDangerSolid} title="Delete this product" aria-label="Delete product"
          onClick={() => setConfirmDelete(true)}><TrashIcon className="size-4" /></button>
        <button className={btnSecondary} onClick={() => setEditing(true)}>Edit</button>
        <button className={btnPrimary} onClick={() => setCreating(true)}><PlusIcon className="size-4" />New project</button>
      </> : undefined} />
    <div className="px-4 py-6 sm:px-8">
      {error !== "" && <div className="mb-4"><Alert variant="error">{error}</Alert></div>}
      {list.error !== null ? <Alert variant="error">{list.error}</Alert>
        : !list.data ? <Loading />
          : projects.length === 0
            ? <EmptyState icon={FolderIcon} title="No projects in this product"
                description={canWrite ? "Add the first project — frontend, backend, infra, whatever this product is made of." : "Nothing here yet."} />
            : <>
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Projects in {product.name}</h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">Open a project to work on its boards, repos, pipelines and runs.</p>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {projects.map(project => <ProjectCard key={project.id} org={org} project={project} />)}
              </div>
            </>}
    </div>

    {creating && <NewProject api={api} product={product}
      onClose={() => setCreating(false)}
      onCreated={project => { setCreating(false); navigate(paths.project(org.slug, product.slug, project.slug)); }} />}

    {editing && <EditProduct api={api} product={product} onClose={() => setEditing(false)}
      onSaved={() => { setEditing(false); list.reload(); }} />}

    {confirmDelete && <Modal title={`Delete ${product.name}`} onClose={() => { if (!busy) setConfirmDelete(false); }}
      footer={<><button className={btnSecondary} disabled={busy} onClick={() => setConfirmDelete(false)}>Cancel</button>
        <button className={btnDangerSolid} disabled={busy} onClick={() => void remove()}>{busy ? "Deleting…" : "Delete"}</button></>}>
      <p>Only an empty product can be deleted. Move or delete its projects first.</p>
    </Modal>}
  </>;
}

function ProjectCard({ org, project }: { org: Organization; project: Project }) {
  return <a href={paths.project(org.slug, project.productSlug, project.slug)}
    onClick={event => { event.preventDefault(); navigate(paths.project(org.slug, project.productSlug, project.slug)); }}
    className="group flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-colors hover:border-indigo-400 hover:shadow-md dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-indigo-400/60">
    <span className="flex items-start gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500 transition-colors group-hover:bg-indigo-50 group-hover:text-indigo-600 dark:bg-neutral-800 dark:text-neutral-400 dark:group-hover:bg-indigo-500/15 dark:group-hover:text-indigo-300">
        <FolderIcon aria-hidden="true" className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-semibold text-slate-900 dark:text-neutral-100">{project.name}</span>
          <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">Project</span>
        </span>
        <span className="mt-0.5 block truncate font-mono text-[10px] text-slate-400 dark:text-neutral-500">{project.slug}</span>
      </span>
      <ChevronRightIcon aria-hidden="true" className="mt-1 size-4 shrink-0 text-slate-300 transition-colors group-hover:text-indigo-500 dark:text-neutral-600" />
    </span>
    <span className="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-500 dark:text-neutral-400">{project.description ?? "No description"}</span>
    <span className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] font-medium text-indigo-600 dark:border-neutral-800 dark:text-indigo-400">
      Open project <span aria-hidden="true">→</span>
    </span>
  </a>;
}

function NewProject({ api, product, onClose, onCreated }: {
  api: ReturnType<FlowistryClient["products"]>; product: Product;
  onClose: () => void; onCreated: (project: Project) => void;
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      onCreated(await api.createProject(product.slug, {
        slug: slugify(slug !== "" ? slug : name), name: name.trim(),
        description: description.trim() || undefined,
      }));
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  return <Modal title={`New project in ${product.name}`} onClose={onClose} width="max-w-2xl"
    footer={<><button className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy || name.trim() === ""} onClick={e => void submit(e as unknown as FormEvent)}>
        {busy ? "Creating…" : "Create project"}</button></>}>
    <form onSubmit={submit} className="space-y-3">
      <label className="block text-sm">Name
        <input className={`${inputCls} mt-1`} autoFocus maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="block text-sm">Slug
        <input className={`${inputCls} mt-1 font-mono text-xs`} maxLength={80} placeholder={slugify(name)} value={slug} onChange={e => setSlug(e.target.value)} /></label>
      <div className="text-sm">Description
        <div className="mt-1"><MarkdownEditor label="Description" limit={600} body={description} onChange={setDescription} /></div></div>
      {error !== "" && <Alert variant="error">{error}</Alert>}
    </form>
  </Modal>;
}

function EditProduct({ api, product, onClose, onSaved }: {
  api: ReturnType<FlowistryClient["products"]>; product: Product;
  onClose: () => void; onSaved: () => void;
}) {
  const [name, setName] = useState(product.name);
  const [description, setDescription] = useState(product.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true); setError("");
    try { await api.update(product.slug, { name: name.trim(), description }); onSaved(); }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  return <Modal title="Edit product" onClose={onClose} width="max-w-2xl"
    footer={<><button className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy || name.trim() === ""} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button></>}>
    <div className="space-y-3">
      <label className="block text-sm">Name
        <input className={`${inputCls} mt-1`} maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
      <div className="text-sm">Description
        <div className="mt-1"><MarkdownEditor label="Description" limit={600} body={description} onChange={setDescription} /></div></div>
      {error !== "" && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}
