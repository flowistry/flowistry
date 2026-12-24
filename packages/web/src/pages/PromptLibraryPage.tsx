import { useMemo, useState } from "react";
import { grants, type AuthContext, type FlowistryClient, type Organization, type Project, type PromptTemplate } from "@flowistry/core";
import { paths } from "../router.js";
import { useResource } from "../useResource.js";
import Alert from "../components/Alert.js";
import MarkdownEditor from "../components/MarkdownEditor.js";
import Modal from "../components/Modal.js";
import PageHeader from "../components/PageHeader.js";
import { FileTextIcon, PlusIcon, TrashIcon } from "../components/icons.js";
import { apiErrorMessage, btnPrimary, btnSecondary, inputCls, Loading } from "../components/ui.js";

interface Props { client: FlowistryClient; ctx: AuthContext; org: Organization; project: Project; }

const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900";

/** A project's reusable prompt templates: text node fields can start from. */
export default function PromptLibraryPage({ client, ctx, org, project }: Props) {
  const canWrite = grants(ctx.permissions, "project:write");
  return <>
    <PageHeader icon={FileTextIcon}
      crumbs={[
        { label: org.name, to: paths.org(org.slug) },
        { label: "Products", to: paths.org(org.slug, "projects") },
        { label: project.productName, to: paths.product(org.slug, project.productSlug) },
        { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) },
        { label: "Prompt Library" },
      ]}
      title="Prompt Library"
      subtitle={`${project.name} · reusable prompt templates for LLM Call, Agent and template fields`} />
    <div className="px-4 py-6 sm:px-8">
      <PromptLibrary client={client} org={org} project={project} canWrite={canWrite} />
    </div>
  </>;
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
  if (resource.data === undefined) return <Loading label="Loading prompts…" />;

  return <section className={card}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">Saved prompts</h2>
        <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-500 dark:text-neutral-400">
          Reusable text that node fields can start from, with <code className="font-mono">{"{{ $port }}"}</code> slots.
          A popup copies the chosen text into the field, so editing a prompt here never rewrites a flow that already used it.
        </p>
      </div>
      {canWrite && <button type="button" className={btnSecondary} onClick={() => setAdding(true)}>
        <PlusIcon aria-hidden="true" className="size-4" />Add prompt
      </button>}
    </div>
    {resource.data.length === 0
      ? <div className="mt-5 rounded-xl border border-dashed border-slate-300 px-4 py-10 text-center dark:border-neutral-700">
          <FileTextIcon aria-hidden="true" className="mx-auto size-8 text-slate-300 dark:text-neutral-600" />
          <p className="mt-2 text-sm font-medium text-slate-700 dark:text-neutral-200">No saved prompts yet</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
            Save a prompt once and reuse it from LLM Call, Agent and template fields across your pipelines.
          </p>
          {canWrite && <button type="button" className={`${btnPrimary} mt-4`} onClick={() => setAdding(true)}>
            <PlusIcon aria-hidden="true" className="size-4" />Add prompt
          </button>}
        </div>
      : <ul className="mt-4 divide-y divide-slate-100 dark:divide-neutral-800">
          {resource.data.map(item => <TemplateRow key={item.id} item={item} canWrite={canWrite}
            onPatch={input => run(() => api.update(item.id, input))} onRemove={() => run(() => api.remove(item.id))} />)}
        </ul>}
    {error !== "" && <div className="mt-3"><Alert variant="error">{error}</Alert></div>}
    {adding && <NewTemplateModal onClose={() => setAdding(false)}
      onCreate={async input => { await api.create(input); resource.reload(); }} />}
  </section>;
}

/** One saved prompt: rename and rewrite inline, delete outright. */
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
  return <li className="grid items-start gap-2 py-4 first:pt-2 last:pb-0 sm:grid-cols-[minmax(9rem,12rem)_minmax(0,1fr)_auto]">
    {canWrite
      ? <input className={inputCls} maxLength={60} value={name} aria-label={`Name of ${item.name}`}
          placeholder="Prompt name" onChange={e => setName(e.target.value)} />
      : <span className="pt-1.5 text-sm font-medium text-slate-700 dark:text-neutral-200">{item.name}</span>}
    {canWrite
      ? <MarkdownEditor label={`Text of ${item.name}`} limit={8000} body={text} onChange={setText} />
      : <p className="whitespace-pre-wrap pt-1.5 font-mono text-xs text-slate-600 dark:text-neutral-300">{item.text}</p>}
    {canWrite && <span className="flex items-center gap-1.5 pt-0.5">
      <button type="button" className={btnSecondary} disabled={busy || !dirty} onClick={() => void save()}>Save</button>
      <button type="button" aria-label={`Delete ${item.name}`} title="Delete prompt"
        className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-md text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-default disabled:opacity-40 dark:text-neutral-400 dark:hover:bg-red-500/10 dark:hover:text-red-400"
        disabled={busy} onClick={() => void onRemove()}>
        <TrashIcon aria-hidden="true" className="size-4" /></button>
    </span>}
  </li>;
}

/** Create dialog for a saved prompt: a name and the text itself. */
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
  return <Modal title="New prompt" description="Slots read the values wired into whichever node inserts this text."
    width="max-w-2xl" onClose={() => { if (!busy) onClose(); }}
    footer={<><button type="button" className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className={btnPrimary} disabled={busy || !name.trim() || !text.trim()} onClick={() => void save()}>
        {busy ? "Saving…" : "Add prompt"}</button></>}>
    <div className="space-y-3">
      <label className="block text-sm">Name
        <input className={`${inputCls} mt-1`} autoFocus maxLength={60} value={name} placeholder="Acceptance criteria"
          onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void save(); }} /></label>
      <div className="text-sm">Text
        <div className="mt-1"><MarkdownEditor label="Text" limit={8000} body={text}
          placeholder={"Summarise {{ $title }} in three bullets."} onChange={setText} /></div></div>
      {error !== "" && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}
