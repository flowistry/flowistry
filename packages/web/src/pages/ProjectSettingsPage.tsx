import MarkdownField from "../components/MarkdownField.js";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { grants, type AuthContext, type Board, type FlowistryClient, type Organization,
  type Project, type PromptTemplate, type TicketStatusColor, type TicketStatusIcon } from "@flowistry/core";
import { navigate, paths } from "../router.js";
import { useResource } from "../useResource.js";
import Alert from "../components/Alert.js";
import Modal from "../components/Modal.js";
import PageHeader from "../components/PageHeader.js";
import { Select } from "../components/Select.js";
import { StatusIcon, StatusStylePicker } from "../components/StatusIcon.js";
import { ActivityIcon, BookOpenIcon, ChevronDownIcon, ChevronUpIcon, PlusIcon, SettingsIcon, ShieldCheckIcon, TrashIcon, WarningIcon } from "../components/icons.js";
import { apiErrorMessage, btnDanger, btnDangerSolid, btnPrimary, btnSecondary, inputCls, Loading } from "../components/ui.js";
import SecretsPanel from "../components/SecretsPanel.js";
import FieldSettingsPanel from "../components/FieldSettingsPanel.js";
import { ReferenceProvider } from "../components/FieldInputs.js";
import { ExpressionIcon } from "../components/icons.js";
import { DESCRIPTION_LIMIT, useDescriptionImages } from "../components/useDescriptionImages.js";

const MarkdownEditor = lazy(async () => ({ default: (await import("../components/CommentEditor.js")).MarkdownEditor }));

interface Props { client: FlowistryClient; ctx: AuthContext; org: Organization; project: Project; }

const ALL_TABS = [
  { id: "general", label: "General", icon: SettingsIcon },
  { id: "fields", label: "Ticket fields", icon: ExpressionIcon },
  { id: "runner", label: "Runner", icon: ActivityIcon },
  { id: "prompts", label: "Templates", icon: BookOpenIcon },
  { id: "secrets", label: "Secrets", icon: ShieldCheckIcon },
  { id: "danger", label: "Danger zone", icon: WarningIcon },
] as const;
type Tab = (typeof ALL_TABS)[number]["id"];

/** Project settings: general details, templates, secrets, destructive actions. */
export default function ProjectSettingsPage({ client, ctx, org, project }: Props) {
  const canWrite = grants(ctx.permissions, "project:write");
  const canReadSecrets = grants(ctx.permissions, "secret:read");
  const tabs = ALL_TABS.filter(t => t.id !== "secrets" || canReadSecrets);
  const [tab, setTab] = useState<Tab>("general");
  return <>
    <PageHeader icon={SettingsIcon}
      crumbs={[{ label: org.name, to: paths.org(org.slug) }, { label: "Products", to: paths.org(org.slug, "projects") }, { label: project.productName, to: paths.product(org.slug, project.productSlug) },
    { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) }, { label: "Settings" }]}
      title="Project Settings" subtitle={`${project.name} · ${org.name}`} />
    <nav aria-label="Settings sections" className="border-b border-slate-200 dark:border-neutral-800">
      <div className="flex gap-1 overflow-x-auto whitespace-nowrap px-4 sm:px-8">
        {tabs.map(t => <button key={t.id} aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}
          className={`-mb-px flex cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
            tab === t.id
              ? "border-indigo-500 text-indigo-600 dark:text-indigo-400"
              : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700 dark:text-neutral-400 dark:hover:border-neutral-600 dark:hover:text-neutral-200"}`}>
          <t.icon aria-hidden="true" className="size-4" />{t.label}
        </button>)}
      </div>
    </nav>
    <div className="px-4 py-6 sm:px-8">
      {tab === "general" && <GeneralCard client={client} org={org} project={project} canWrite={canWrite} />}
      {tab === "fields" && <ReferenceProvider client={client} ctx={ctx} org={org.slug} project={project.id}>
        <FieldSettingsPanel client={client} org={org.slug} project={project.id} canWrite={canWrite}
          productSlug={project.productSlug} projectSlug={project.slug} />
      </ReferenceProvider>}
      {tab === "runner" && <AgentPoolSettings client={client} org={org} project={project} canWrite={canWrite} />}
      {tab === "prompts" && <PromptLibrary client={client} org={org} project={project} canWrite={canWrite} />}
      {tab === "secrets" && canReadSecrets && <SecretsPanel client={client} org={org.slug} project={project.id}
        canWrite={grants(ctx.permissions, "secret:write")} scopeLabel="project" />}
      {tab === "danger" && <DangerZone client={client} org={org} project={project} canWrite={canWrite} />}
    </div>
  </>;
}

const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900";

function GeneralCard({ client, org, project, canWrite }: { client: FlowistryClient; org: Organization; project: Project; canWrite: boolean }) {
  const resource = useResource(() => client.getProject(org.slug, project.id), [client, org.slug, project.slug]);
  const p = resource.data ?? project;
  const files = useMemo(() => client.files(org.slug, project.id), [client, org.slug, project.id]);
  const images = useDescriptionImages(files, org, project);
  const [name, setName] = useState(p.name);
  const [description, setDescription] = useState(p.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = name.trim() !== "" && (name !== p.name || description !== (p.description ?? ""));

  async function save() {
    setBusy(true); setError("");
    try {
      const body = await images.upload(description);
      if (body.length > 2000) throw new Error("Description exceeds 2,000 characters.");
      await client.updateProject(org.slug, project.slug, { name: name.trim(), description: body });
      images.clear();
      resource.reload();
    }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }
  return <section className={card}>
    <h2 className="text-lg font-semibold">General</h2>
    <div className="mt-3 space-y-3">
      <label className="block text-sm">Name
        <input className={`${inputCls} mt-1`} maxLength={80} disabled={!canWrite || busy} value={name} onChange={e => setName(e.target.value)} /></label>
      <div className="text-sm">Description
        <div className="mt-1 overflow-hidden rounded-xl border border-slate-300 bg-white dark:border-neutral-700 dark:bg-neutral-950/50">
          <Suspense fallback={<Loading label="Loading editor…" />}>
            <MarkdownEditor label="Description" body={description} limit={2000} busy={!canWrite || busy}
              addImage={images.stage} resolve={images.resolve} onSubmit={() => void save()} hint="save"
              onChange={setDescription} />
          </Suspense>
        </div>
        {images.progress && <p role="status" className="mt-1 text-xs text-slate-500 dark:text-neutral-400">{images.progress}</p>}
        {description.length > 2000 && <Alert variant="error">Description exceeds 2,000 characters.</Alert>}
      </div>
      {error !== "" && <Alert variant="error">{error}</Alert>}
      {canWrite && <div className="flex justify-end">
        <button className={btnPrimary} disabled={!dirty || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save changes"}</button>
      </div>}
    </div>
  </section>;
}


/** Project → Agent Pool assignment: which runners may execute this project's pipelines. */
function AgentPoolSettings({ client, org, project, canWrite }: { client: FlowistryClient; org: Organization; project: Project; canWrite: boolean }) {
  const api = useMemo(() => client.agentPools(), [client]);
  const pools = useResource(() => api.list(), [api]);
  const currentResource = useResource(() => client.getProject(org.slug, project.id), [client, org.slug, project.id]);
  const current = currentResource.data ?? project;
  const [selected, setSelected] = useState(current.agentPoolId ?? "");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (loaded || currentResource.data === undefined) return;
    setSelected(currentResource.data.agentPoolId ?? "");
    setLoaded(true);
  }, [currentResource.data, loaded]);

  async function save() {
    setBusy(true); setMessage(null);
    try {
      await client.setProjectAgentPool(org.slug, project.id, selected === "" ? null : selected);
      await currentResource.reload();
      setMessage({ kind: "ok", text: "Agent Pool assignment saved." });
    } catch (err) { setMessage({ kind: "error", text: apiErrorMessage(err) }); }
    finally { setBusy(false); }
  }

  if (pools.error !== null) return <section className={card}><Alert variant="error">{pools.error}</Alert></section>;
  if (pools.data === undefined) return <section className={card}><Loading label="Loading Agent Pools…" /></section>;
  const dirty = selected !== (current.agentPoolId ?? "");
  return <div className="max-w-2xl space-y-4">
    <section className={card}>
      <h2 className="text-lg font-semibold">Agent Pool</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">
        New runs for “{project.name}” are dispatched to Agent Managers in this pool. A project without a pool cannot
        dispatch runs. Changing the pool moves still-queued runs to the new pool; active runs finish where they started.
      </p>
      <label className="mt-4 block text-sm">Execution pool
        <Select className="mt-1" label="Execution pool" value={selected} disabled={!canWrite || busy}
          onChange={value => { setSelected(value); setMessage(null); }}
          options={[
            { value: "", label: "No pool — dispatch disabled" },
            ...(selected !== "" && !pools.data.items.some(pool => pool.id === selected)
              ? [{ value: selected, label: "Missing pool" }] : []),
            ...pools.data.items.map(pool => ({
              value: pool.id,
              label: pool.name,
              caption: `${pool.onlineManagerCount} online manager${pool.onlineManagerCount === 1 ? "" : "s"}`,
            })),
          ]} />
      </label>
      {pools.data.items.length === 0 && <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
        No Agent Pools exist yet. Create one in Flowistry Settings → Agent Pools.
      </p>}
      {message !== null && <div className="mt-3"><Alert variant={message.kind === "ok" ? "info" : "error"}>{message.text}</Alert></div>}
      {canWrite && <div className="mt-4 flex justify-end">
        <button className={btnPrimary} disabled={!dirty || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save assignment"}</button>
      </div>}
    </section>
  </div>;
}

/** Board columns and ticket types are the same kind of per-board data. */
interface Vocabulary {
  id: string;
  name: string;
  sortOrder: number;
  icon: TicketStatusIcon;
  color: TicketStatusColor;
}

type VocabularyPatch = { name?: string; icon?: TicketStatusIcon; color?: TicketStatusColor; sortOrder?: number };

/** Vocabulary for one board: every fetch and create is scoped to that board. */
export function BoardVocabularyEditor({ api, board, canWrite }: {
  api: ReturnType<FlowistryClient["tickets"]>; board: Board; canWrite: boolean;
}) {
  const statuses = useResource(() => api.statuses(board.id), [api, board.id]);
  const types = useResource(() => api.types(board.id), [api, board.id]);
  const list = useResource(() => api.list(board.id), [api, board.id]);
  const error = statuses.error ?? types.error ?? list.error ?? null;

  const counts = useMemo(() => {
    const byStatus = new Map<string, number>();
    const byType = new Map<string, number>();
    for (const t of list.data ?? []) {
      byStatus.set(t.statusId, (byStatus.get(t.statusId) ?? 0) + 1);
      byType.set(t.typeId, (byType.get(t.typeId) ?? 0) + 1);
    }
    return { byStatus, byType };
  }, [list.data]);

  const reloadAll = () => { statuses.reload(); types.reload(); list.reload(); };
  if (error !== null) return <Alert variant="error">{error}</Alert>;
  if (statuses.data === undefined || types.data === undefined) return <Loading label="Loading board vocabulary…" />;
  return <div className="space-y-4">
    <VocabularyCard heading={`${board.name} — columns`} noun="column"
      hint="Ticket workflow on this board, left to right. Names, icons and colors are unique per board."
      items={statuses.data} counts={counts.byStatus} canWrite={canWrite} reload={reloadAll}
      create={input => api.createStatus(input, board.id)} patch={(id, input) => api.updateStatus(id, input)}
      remove={id => api.removeStatus(id)} />
    <VocabularyCard heading={`${board.name} — ticket types`} noun="type"
      hint="What a ticket on this board is: triage kinds like Bug or Feature. The first one is the default for new tickets on this board."
      items={types.data} counts={counts.byType} canWrite={canWrite} reload={reloadAll}
      create={input => api.createType(input, board.id)} patch={(id, input) => api.updateType(id, input)}
      remove={id => api.removeType(id)} />
  </div>;
}

/** One vocabulary editor: rename, restyle, reorder, add, remove. */
function VocabularyCard({ heading, hint, noun, items, counts, canWrite, reload, create, patch, remove }: {
  heading: string; hint: string; noun: string; items: Vocabulary[]; counts: Map<string, number>; canWrite: boolean;
  reload: () => void;
  create: (input: { name: string; icon: TicketStatusIcon; color: TicketStatusColor }) => Promise<unknown>;
  patch: (id: string, input: VocabularyPatch) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const ordered = [...items].sort((a, b) => a.sortOrder - b.sortOrder);

  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError("");
    try { await action(); reload(); }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }
  const move = (index: number, delta: number) => {
    const item = ordered[index]!;
    const other = ordered[index + delta];
    if (other === undefined) return;
    void run(async () => {
      await patch(item.id, { sortOrder: other.sortOrder });
      await patch(other.id, { sortOrder: item.sortOrder });
    });
  };

  const arrow = "grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-slate-500 hover:bg-slate-100 disabled:cursor-default disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-neutral-800";
  // Grid, not flex: the name input must shrink (minmax(0,1fr)) so the row never overflows the card.
  const rowCls = "grid items-center gap-2 " +
    (canWrite ? "grid-cols-[auto_auto_minmax(0,1fr)_4.5rem_auto]" : "grid-cols-[auto_minmax(0,1fr)_4.5rem]");

  return <section className={card}>
    <h2 className="text-lg font-semibold">{heading}</h2>
    <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">{hint}</p>
    <ul className="mt-4 space-y-2">
      {ordered.map((item, i) => <li key={item.id} className={rowCls}>
        {canWrite
          ? <StatusStylePicker name={item.icon} color={item.color} disabled={busy}
              onChange={style => void run(() => patch(item.id, style))} />
          : <StatusIcon name={item.icon} color={item.color} className="size-4 shrink-0" />}
        {canWrite && <span className="flex flex-col gap-0.5">
          <button aria-label={`Move ${item.name} up`} className={arrow} disabled={busy || i === 0} onClick={() => move(i, -1)}>
            <ChevronUpIcon aria-hidden="true" className="size-3.5" /></button>
          <button aria-label={`Move ${item.name} down`} className={arrow} disabled={busy || i === ordered.length - 1} onClick={() => move(i, 1)}>
            <ChevronDownIcon aria-hidden="true" className="size-3.5" /></button>
        </span>}
        {canWrite
          ? <input className={inputCls} disabled={busy} maxLength={40} defaultValue={item.name} aria-label={`Rename ${item.name}`}
              onBlur={e => {
                const v = e.target.value.trim();
                if (v !== "" && v !== item.name) void run(() => patch(item.id, { name: v }));
                else e.target.value = item.name;
              }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />
          : <span className="min-w-0 truncate text-sm text-slate-700 dark:text-neutral-200">{item.name}</span>}
        <span className="text-right text-xs tabular-nums text-slate-500 dark:text-neutral-400">{counts.get(item.id) ?? 0} used</span>
        {canWrite && <button aria-label={`Delete ${item.name}`} title={`Delete ${noun}`} className={arrow} disabled={busy}
          onClick={() => void run(() => remove(item.id))}>
          <TrashIcon aria-hidden="true" className="size-4" /></button>}
      </li>)}
    </ul>
    {canWrite && <button className="mt-4 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-slate-300 px-3.5 text-sm font-medium text-slate-600 transition-colors hover:border-indigo-400 hover:text-indigo-600 disabled:cursor-default disabled:opacity-50 dark:border-neutral-600 dark:text-neutral-300 dark:hover:border-indigo-400 dark:hover:text-indigo-400"
      disabled={busy} onClick={() => setAdding(true)}>
      <PlusIcon aria-hidden="true" className="size-4" />Add {noun}
    </button>}
    {error !== "" && <div className="mt-3"><Alert variant="error">{error}</Alert></div>}
    {adding && <NewVocabularyModal noun={noun} onClose={() => setAdding(false)} onCreate={async input => {
      await create(input);
      reload();
    }} />}
  </section>;
}

/** Create dialog for a vocabulary entry: name plus icon & color. */
function NewVocabularyModal({ noun, onClose, onCreate }: {
  onClose: () => void;
  noun: string;
  onCreate: (input: { name: string; icon: TicketStatusIcon; color: TicketStatusColor }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<TicketStatusIcon>("circle-dot");
  const [color, setColor] = useState<TicketStatusColor>("slate");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (!name.trim()) return;
    setBusy(true); setError("");
    try { await onCreate({ name: name.trim(), icon, color }); onClose(); }
    catch (err) { setError(apiErrorMessage(err)); setBusy(false); }
  }
  return <Modal title={`New ${noun}`} description="Pick a name, then style it — the board renders entries in order."
    onClose={() => { if (!busy) onClose(); }}
    footer={<><button className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy || !name.trim()} onClick={() => void save()}>
        {busy ? "Adding…" : `Add ${noun}`}</button></>}>
    <div className="space-y-3">
      <label className="block text-sm">Name
        <input className={`${inputCls} mt-1`} autoFocus maxLength={40} disabled={busy} value={name} placeholder={noun === "column" ? "In Review" : "Improvement"}
          onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void save(); }} /></label>
      <div className="flex items-end gap-3">
        <span className="text-sm">Icon & color
          <span className="mt-1 block"><StatusStylePicker name={icon} color={color} disabled={busy}
            onChange={({ icon, color }) => { if (icon !== undefined) setIcon(icon); if (color !== undefined) setColor(color); }} /></span></span>
      </div>
      {error !== "" && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}

function DangerZone({ client, org, project, canWrite }: { client: FlowistryClient; org: Organization; project: Project; canWrite: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setBusy(true); setError("");
    try { await client.deleteProject(org.slug, project.id); navigate(paths.org(org.slug)); }
    catch (err) { setError(apiErrorMessage(err)); setBusy(false); }
  }
  return <section className="rounded-xl border border-red-200 bg-red-50/50 p-5 dark:border-red-500/30 dark:bg-red-500/5">
    <h2 className="text-lg font-semibold text-red-700 dark:text-red-400">Delete this project</h2>
    <p className="mt-1 text-sm text-slate-600 dark:text-neutral-300">
      Removes “{project.name}” with all of its pipelines, runs and tickets. This cannot be undone.
    </p>
    {error !== "" && <div className="mt-3"><Alert variant="error">{error}</Alert></div>}
    {canWrite && <button className={`${btnDangerSolid} mt-4`} disabled={busy} onClick={() => setConfirming(true)}>
      <TrashIcon aria-hidden="true" className="size-4" />Delete project
    </button>}
    {confirming && <Modal title={`Delete “${project.name}”?`} onClose={() => { if (!busy) setConfirming(false); }}
      footer={<><button className={btnSecondary} disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
        <button className={btnDangerSolid} disabled={busy} onClick={() => void remove()}>{busy ? "Deleting…" : "Delete project"}</button></>}>
      <p>All pipelines, runs and tickets in this project will be permanently deleted.</p>
    </Modal>}
  </section>;
}

/**
 * The project's template library: reusable `{{ … }}` text a node popup copies into a field. Editing
 * an entry here changes future inserts only — a flow that already used it keeps its own text, so a
 * saved run still renders what it rendered then.
 */
function PromptLibrary({ client, org, project, canWrite }: { client: FlowistryClient; org: Organization; project: Project; canWrite: boolean }) {
  const api = useMemo(() => client.templates(org.slug, project.id), [client, org.slug, project.slug]);
  const resource = useResource(api.list, [api]);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<unknown>) {
    setError("");
    try { await action(); resource.reload(); }
    catch (err) { setError(apiErrorMessage(err)); }
  }
  if (resource.error !== null) return <Alert variant="error">{resource.error}</Alert>;
  if (resource.data === undefined) return <Loading label="Loading templates…" />;

  return <section className={card}>
    <h2 className="text-lg font-semibold">Prompt templates</h2>
    <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">
      Text a node field can start from, with <code className="font-mono">{"{{ $port }}"}</code> slots. A popup copies the
      chosen text into the field, so renaming or rewriting one here never rewrites a flow that used it.
    </p>
    <ul className="mt-4 space-y-3">
      {resource.data.map(item => <TemplateRow key={item.id} item={item} canWrite={canWrite}
        onPatch={input => run(() => api.update(item.id, input))} onRemove={() => run(() => api.remove(item.id))} />)}
    </ul>
    {resource.data.length === 0 && <p className="text-sm text-slate-500 dark:text-neutral-400">Nothing saved yet.</p>}
    {canWrite && <button className="mt-4 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-slate-300 px-3.5 text-sm font-medium text-slate-600 transition-colors hover:border-indigo-400 hover:text-indigo-600 dark:border-neutral-600 dark:text-neutral-300 dark:hover:border-indigo-400 dark:hover:text-indigo-400"
      onClick={() => setAdding(true)}>
      <PlusIcon aria-hidden="true" className="size-4" />Add template
    </button>}
    {error !== "" && <div className="mt-3"><Alert variant="error">{error}</Alert></div>}
    {adding && <NewTemplateModal onClose={() => setAdding(false)}
      onCreate={async input => { await api.create(input); resource.reload(); }} />}
  </section>;
}

/** One saved template: rename and rewrite inline, delete outright. */
function TemplateRow({ item, canWrite, onPatch, onRemove }: {
  item: PromptTemplate; canWrite: boolean;
  onPatch: (input: { name?: string; text?: string }) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const [name, setName] = useState(item.name);
  const [text, setText] = useState(item.text);
  const [busy, setBusy] = useState(false);
  const dirty = name.trim() !== "" && text.trim() !== "" && (name !== item.name || text !== item.text);

  async function save() {
    setBusy(true);
    await onPatch({ name: name.trim(), text });
    setBusy(false);
  }
  return <li className="grid items-start gap-2 sm:grid-cols-[minmax(9rem,12rem)_minmax(0,1fr)_auto]">
    {canWrite
      ? <input className={inputCls} maxLength={60} value={name} aria-label={`Name of ${item.name}`}
          placeholder="template name" onChange={e => setName(e.target.value)} />
      : <span className="pt-1.5 text-sm font-medium text-slate-700 dark:text-neutral-200">{item.name}</span>}
    {canWrite
      ? <MarkdownField label={`Text of ${item.name}`} rows={3} maxLength={8000} value={text} onChange={setText} />
      : <p className="whitespace-pre-wrap pt-1.5 font-mono text-xs text-slate-600 dark:text-neutral-300">{item.text}</p>}
    {canWrite && <span className="flex items-center gap-1.5 pt-0.5">
      <button className={btnSecondary} disabled={busy || !dirty} onClick={() => void save()}>Save</button>
      <button aria-label={`Delete ${item.name}`} title="Delete template"
        className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:cursor-default disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-red-500/10 dark:hover:text-red-400"
        disabled={busy} onClick={() => void onRemove()}>
        <TrashIcon aria-hidden="true" className="size-4" /></button>
    </span>}
  </li>;
}

/** Create dialog for a saved template: a name and the text itself. */
function NewTemplateModal({ onClose, onCreate }: {
  onClose: () => void;
  onCreate: (input: { name: string; text: string }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (!name.trim() || !text.trim()) return;
    setBusy(true); setError("");
    try { await onCreate({ name: name.trim(), text }); onClose(); }
    catch (err) { setError(apiErrorMessage(err)); setBusy(false); }
  }
  return <Modal title="New template" description="Slots read the values wired into whichever node inserts this text."
    onClose={() => { if (!busy) onClose(); }}
    footer={<><button className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy || !name.trim() || !text.trim()} onClick={() => void save()}>
        {busy ? "Saving…" : "Add template"}</button></>}>
    <div className="space-y-3">
      <label className="block text-sm">Name
        <input className={`${inputCls} mt-1`} autoFocus maxLength={60} value={name} placeholder="Acceptance criteria"
          onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void save(); }} /></label>
      <div className="text-sm">Text
        <MarkdownField label="Text" className="mt-1" maxLength={8000} value={text}
          placeholder={"Summarise {{ $title }} in three bullets."} onChange={setText} /></div>
      {error !== "" && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}
