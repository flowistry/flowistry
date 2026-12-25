import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { grants, type AuthContext, type FlowistryClient, type Organization, type Project, type PromptTemplate } from "@flowistry/core";
import { paths } from "../router.js";
import { useResource } from "../useResource.js";
import Alert from "../components/Alert.js";
import EmptyState from "../components/EmptyState.js";
import MarkdownEditor from "../components/MarkdownEditor.js";
import Modal from "../components/Modal.js";
import PageHeader from "../components/PageHeader.js";
import { FileTextIcon, PlusIcon, SaveIcon, TrashIcon } from "../components/icons.js";
import { apiErrorMessage, btnDanger, btnDangerSolid, btnPrimary, btnSecondary, inputCls, Loading } from "../components/ui.js";

interface Props { client: FlowistryClient; ctx: AuthContext; org: Organization; project: Project; }

const card = "rounded-xl border border-slate-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900";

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
      subtitle={`${project.name} — reusable prompt templates for LLM Call, Agent and template fields`} />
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDirty, setSelectedDirty] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const reportDirty = useCallback((dirty: boolean) => setSelectedDirty(dirty), []);
  if (resource.error !== null) return <Alert variant="error">{resource.error}</Alert>;
  if (resource.data === undefined) return <Loading label="Loading prompts…" />;

  const prompts = resource.data;
  const selected = prompts.find(item => item.id === selectedId) ?? prompts[0];

  function requestSelect(id: string) {
    if (id === selected?.id) return;
    if (selectedDirty) { setPendingId(id); return; }
    setSelectedId(id);
    setSelectedDirty(false);
  }

  function selectNow(id: string) {
    setSelectedId(id);
    setPendingId(null);
    setSelectedDirty(false);
  }

  return <>
    <div className="grid items-start gap-5 xl:grid-cols-[20rem_minmax(0,1fr)]">
      <aside className={`${card} min-w-0 overflow-hidden xl:sticky xl:top-4`}>
        <div className="border-b border-slate-100 px-4 py-4 dark:border-neutral-800">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-neutral-100">
              Saved prompts <span className="ml-1 text-xs font-normal tabular-nums text-slate-400 dark:text-neutral-500">{prompts.length}</span>
            </h2>
            {canWrite && <button type="button" className={btnSecondary} onClick={() => setAdding(true)}>
              <PlusIcon aria-hidden="true" className="size-4" />Add prompt
            </button>}
          </div>
          <p className="mt-1.5 text-xs leading-5 text-slate-500 dark:text-neutral-400">
            Reusable text for LLM Call, Agent and template fields, with <code className="font-mono">{"{{ $port }}"}</code> slots.
            Editing never rewrites a flow that already used it.
          </p>
        </div>
        <div className="p-2">
          {prompts.length === 0
            ? <p className="px-2 py-6 text-center text-xs text-slate-500 dark:text-neutral-400">No saved prompts yet.</p>
            : <ul className="max-h-72 space-y-0.5 overflow-y-auto xl:max-h-[calc(100dvh-16rem)]">
                {prompts.map(item => {
                  const active = item.id === selected?.id;
                  return <li key={item.id}>
                    <button type="button" title={item.name} aria-current={active ? "true" : undefined}
                      onClick={() => requestSelect(item.id)}
                      className={`group flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 ${
                        active
                          ? "bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300"
                          : "text-slate-700 hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                      }`}>
                      <FileTextIcon aria-hidden="true" className={`size-4 shrink-0 ${
                        active ? "text-indigo-500 dark:text-indigo-300" : "text-slate-400 dark:text-neutral-500"
                      }`} />
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                      {active && selectedDirty && <span title="Unsaved changes" aria-label="Unsaved changes"
                        className="size-1.5 shrink-0 rounded-full bg-amber-500" />}
                    </button>
                  </li>;
                })}
              </ul>}
        </div>
      </aside>
      {selected === undefined
        ? <EmptyState icon={FileTextIcon} title="No saved prompts yet"
            description="Save a prompt once and reuse it from LLM Call, Agent and template fields across your pipelines.">
            {canWrite && <button type="button" className={btnPrimary} onClick={() => setAdding(true)}>
              <PlusIcon aria-hidden="true" className="size-4" />Add prompt
            </button>}
          </EmptyState>
        : <PromptEditor key={selected.id} item={selected} canWrite={canWrite}
            onPatch={async input => { const updated = await api.update(selected.id, input); resource.reload(); return updated; }}
            onRemove={async () => { await api.remove(selected.id); setSelectedDirty(false); resource.reload(); }}
            onDirtyChange={reportDirty} />}
    </div>
    {adding && <NewTemplateModal onClose={() => setAdding(false)}
      onCreate={async input => {
        const created = await api.create(input);
        resource.reload();
        if (selectedDirty) setPendingId(created.id);
        else { setSelectedId(created.id); setSelectedDirty(false); }
      }} />}
    {pendingId !== null && <Modal title="Discard unsaved changes?" onClose={() => setPendingId(null)}
      footer={<><button type="button" className={btnSecondary} onClick={() => setPendingId(null)}>Keep editing</button>
        <button type="button" className={btnDangerSolid} onClick={() => selectNow(pendingId)}>Discard changes</button></>}>
      <p className="text-sm leading-6 text-slate-600 dark:text-neutral-300">
        Changes to <strong className="font-semibold text-slate-900 dark:text-neutral-100">“{selected?.name ?? "this prompt"}”</strong> haven’t
        been saved. Switching prompts will discard them.
      </p>
    </Modal>}
  </>;
}

/** The selected prompt: editable header, description editor and save/delete actions. */
function PromptEditor({ item, canWrite, onPatch, onRemove, onDirtyChange }: {
  item: PromptTemplate; canWrite: boolean;
  onPatch: (input: { name?: string; text?: string }) => Promise<PromptTemplate>;
  onRemove: () => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [savedName, setSavedName] = useState(item.name);
  const [savedText, setSavedText] = useState(item.text);
  const [name, setName] = useState(item.name);
  const [text, setText] = useState(item.text);
  const [renaming, setRenaming] = useState(false);
  const [renameStart, setRenameStart] = useState(item.name);
  const renameCancelled = useRef(false);
  const [dialog, setDialog] = useState<"save" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [renamingBusy, setRenamingBusy] = useState(false);
  const [error, setError] = useState("");
  const [renameError, setRenameError] = useState("");
  const locked = busy || renamingBusy;
  const valid = name.trim() !== "" && text.trim() !== "";
  const dirty = name.trim() !== savedName || text.trim() !== savedText;

  useEffect(() => { onDirtyChange(text.trim() !== savedText); }, [text, savedText, onDirtyChange]);

  function startRename() {
    if (!canWrite || locked) return;
    setRenameError("");
    renameCancelled.current = false;
    setRenameStart(name);
    setRenaming(true);
  }

  function commitRename() {
    setRenaming(false);
    const trimmed = name.trim();
    if (trimmed === "") { setName(savedName); return; }
    setName(trimmed);
    if (trimmed === savedName) return;
    void applyRename(trimmed);
  }

  async function applyRename(nextName: string) {
    setRenamingBusy(true);
    setRenameError("");
    try {
      const updated = await onPatch({ name: nextName });
      setSavedName(updated.name);
      setName(updated.name);
    } catch (err) {
      setRenameError(apiErrorMessage(err));
      setName(savedName);
    } finally { setRenamingBusy(false); }
  }

  function closeDialog() {
    if (busy) return;
    setDialog(null);
    setError("");
  }

  async function save() {
    setBusy(true); setError("");
    try {
      const updated = await onPatch({ name: name.trim(), text });
      setSavedName(updated.name);
      setSavedText(updated.text);
      setName(updated.name);
      setText(updated.text);
      setRenameError("");
      setDialog(null);
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true); setError("");
    try { await onRemove(); setDialog(null); }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  return <section className={`${card} min-w-0 overflow-hidden`}>
    <div className="flex items-center gap-2.5 border-b border-slate-200/80 bg-slate-50/90 px-4 py-3 dark:border-neutral-800 dark:bg-white/[0.035]">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/20">
        <FileTextIcon aria-hidden="true" className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        {renaming && canWrite
          ? <input autoFocus className={`${inputCls} -ml-2 h-8 w-full max-w-md text-sm font-semibold`}
              aria-label={`Prompt name for ${savedName}`} maxLength={60} value={name}
              onFocus={event => event.currentTarget.select()}
              onChange={event => setName(event.target.value)}
              onBlur={() => {
                if (renameCancelled.current) { renameCancelled.current = false; return; }
                commitRename();
              }}
              onKeyDown={event => {
                if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
                else if (event.key === "Escape") {
                  event.preventDefault(); event.stopPropagation();
                  renameCancelled.current = true;
                  setName(renameStart);
                  setRenaming(false);
                }
              }} />
          : canWrite
            ? <button type="button" title="Click to rename" aria-label={`Rename ${savedName}`} onClick={startRename}
                className="-ml-2 flex w-full min-w-0 cursor-text items-center rounded-lg px-2 py-1.5 text-left text-sm font-semibold text-slate-900 transition-[background-color,box-shadow] duration-150 hover:bg-white hover:shadow-xs hover:ring-1 hover:ring-slate-200/80 focus-visible:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-neutral-100 dark:hover:bg-white/[0.08] dark:hover:ring-white/10 dark:focus-visible:bg-white/[0.08]">
                <span className="truncate">{name.trim() || savedName}</span>
              </button>
            : <span className="-ml-2 block truncate rounded-lg px-2 py-1.5 text-sm font-semibold text-slate-900 dark:text-neutral-100">{savedName}</span>}
      </div>
      {dirty && <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-amber-500" />Unsaved
      </span>}
    </div>
    <div className="p-4 sm:p-5">
      {renameError !== "" && <Alert variant="error" className="mb-3">{renameError}</Alert>}
      {canWrite
        ? <>
            <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">Prompt text</span>
              <span className="text-[11px] tabular-nums text-slate-400 dark:text-neutral-500">{text.length} / 8000</span>
            </div>
            <MarkdownEditor label={`Text of ${savedName}`} limit={8000} body={text} busy={locked} onChange={setText} />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3 dark:border-neutral-800">
              <button type="button" className={btnDanger} disabled={locked} onClick={() => { setError(""); setDialog("delete"); }}>
                <TrashIcon aria-hidden="true" className="size-4" />Delete
              </button>
              <div className="flex flex-wrap items-center gap-2.5">
                {dirty && <span role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-amber-500" />Unsaved changes
                </span>}
                <button type="button" className={btnPrimary} disabled={locked || !valid || !dirty}
                  onClick={() => { setError(""); setDialog("save"); }}>
                  <SaveIcon aria-hidden="true" className="size-4" />{busy ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          </>
        : <p className="whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3 font-mono text-xs leading-6 text-slate-700 dark:border-neutral-800 dark:bg-neutral-950/30 dark:text-neutral-300">
            {savedText}
          </p>}
    </div>

    {dialog === "save" && <Modal title="Save prompt changes" onClose={closeDialog}
      footer={<><button type="button" className={btnSecondary} disabled={busy} onClick={closeDialog}>Cancel</button>
        <button type="button" className={btnPrimary} disabled={busy} onClick={() => void save()}>
          <SaveIcon aria-hidden="true" className="size-4" />{busy ? "Saving…" : "Save changes"}
        </button></>}>
      <p className="text-sm leading-6 text-slate-600 dark:text-neutral-300">
        Save changes to <strong className="font-semibold text-slate-900 dark:text-neutral-100">“{name.trim() || savedName}”</strong>?
        Future inserts will use the updated prompt; flows that already inserted it keep their own copy.
      </p>
      {error !== "" && <Alert variant="error" className="mt-3">{error}</Alert>}
    </Modal>}

    {dialog === "delete" && <Modal title={`Delete “${savedName}”?`} onClose={closeDialog}
      footer={<><button type="button" className={btnSecondary} disabled={busy} onClick={closeDialog}>Cancel</button>
        <button type="button" className={btnDangerSolid} disabled={busy} onClick={() => void remove()}>
          <TrashIcon aria-hidden="true" className="size-4" />{busy ? "Deleting…" : "Delete prompt"}
        </button></>}>
      <p className="text-sm leading-6 text-slate-600 dark:text-neutral-300">
        This permanently removes the prompt from this project’s library. Flows that already inserted it keep their own copy.
      </p>
      {error !== "" && <Alert variant="error" className="mt-3">{error}</Alert>}
    </Modal>}
  </section>;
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
