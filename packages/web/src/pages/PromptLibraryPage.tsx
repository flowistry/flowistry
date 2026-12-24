import { useId, useMemo, useRef, useState } from "react";
import { grants, type AuthContext, type FlowistryClient, type Organization, type Project, type PromptTemplate } from "@flowistry/core";
import { paths } from "../router.js";
import { useResource } from "../useResource.js";
import Alert from "../components/Alert.js";
import MarkdownEditor from "../components/MarkdownEditor.js";
import Modal from "../components/Modal.js";
import PageHeader from "../components/PageHeader.js";
import { ChevronRightIcon, FileTextIcon, PlusIcon, SaveIcon, TrashIcon } from "../components/icons.js";
import { apiErrorMessage, btnDanger, btnDangerSolid, btnPrimary, btnSecondary, inputCls, Loading } from "../components/ui.js";

interface Props { client: FlowistryClient; ctx: AuthContext; org: Organization; project: Project; }

const card = "rounded-xl border border-slate-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900";
const accordion = "overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs transition-[border-color,box-shadow] hover:border-slate-300 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-neutral-700";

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
  if (resource.error !== null) return <Alert variant="error">{resource.error}</Alert>;
  if (resource.data === undefined) return <Loading label="Loading prompts…" />;

  return <section className={`${card} overflow-hidden`}>
    <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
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
    <div className="border-t border-slate-100 bg-slate-50/50 p-4 dark:border-neutral-800 dark:bg-neutral-950/20 sm:p-5">
      {resource.data.length === 0
        ? <div className="rounded-xl border border-dashed border-slate-300 bg-white/60 px-4 py-10 text-center dark:border-neutral-700 dark:bg-neutral-900/40">
            <FileTextIcon aria-hidden="true" className="mx-auto size-8 text-slate-300 dark:text-neutral-600" />
            <p className="mt-2 text-sm font-medium text-slate-700 dark:text-neutral-200">No saved prompts yet</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
              Save a prompt once and reuse it from LLM Call, Agent and template fields across your pipelines.
            </p>
            {canWrite && <button type="button" className={`${btnPrimary} mt-4`} onClick={() => setAdding(true)}>
              <PlusIcon aria-hidden="true" className="size-4" />Add prompt
            </button>}
          </div>
        : <ul className="space-y-3">
            {resource.data.map(item => <TemplateAccordion key={item.id} item={item} canWrite={canWrite}
              onPatch={async input => { const updated = await api.update(item.id, input); resource.reload(); return updated; }}
              onRemove={async () => { await api.remove(item.id); resource.reload(); }} />)}
          </ul>}
    </div>
    {adding && <NewTemplateModal onClose={() => setAdding(false)}
      onCreate={async input => { await api.create(input); resource.reload(); }} />}
  </section>;
}

/** One saved prompt: a collapsible block whose title becomes an inline rename input when clicked. */
function TemplateAccordion({ item, canWrite, onPatch, onRemove }: {
  item: PromptTemplate; canWrite: boolean;
  onPatch: (input: { name?: string; text?: string }) => Promise<PromptTemplate>;
  onRemove: () => Promise<void>;
}) {
  const panelId = useId();
  const [expanded, setExpanded] = useState(true);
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

  function startRename() {
    if (!canWrite || locked) return;
    setRenameError("");
    renameCancelled.current = false;
    setRenameStart(name);
    setExpanded(true);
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

  return <li className={accordion}>
    <div
      onClick={event => {
        if (event.target instanceof Element && event.target.closest("button, input, a, textarea") !== null) return;
        setExpanded(value => !value);
      }}
      className={`flex cursor-pointer items-center gap-2 px-2.5 py-2.5 transition-colors sm:gap-2.5 sm:px-3 ${
        expanded
          ? "border-b border-slate-200/80 bg-slate-50/90 dark:border-neutral-800 dark:bg-white/[0.035]"
          : "bg-slate-50/70 dark:bg-white/[0.02]"
      }`}
    >
      <button type="button" aria-label={`${expanded ? "Collapse" : "Expand"} ${savedName}`} aria-expanded={expanded}
        aria-controls={panelId} onClick={() => setExpanded(value => !value)}
        className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-slate-500 transition-colors hover:bg-white hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-neutral-100">
        <ChevronRightIcon aria-hidden="true"
          className={`size-4 transition-transform duration-150 motion-reduce:transition-none ${expanded ? "rotate-90" : ""}`} />
      </button>
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/20">
        <FileTextIcon aria-hidden="true" className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        {renaming && canWrite
          ? <input autoFocus className={`${inputCls} -ml-2 h-8 w-full max-w-md text-sm font-semibold`}
              aria-label={`Prompt name for ${savedName}`} maxLength={60} value={name}
              onFocus={event => event.currentTarget.select()}
              onChange={event => setName(event.target.value)}
              onClick={event => event.stopPropagation()}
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
    {expanded && <div id={panelId} role="region" aria-label={`${savedName} prompt`} className="p-3.5 sm:p-4">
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
    </div>}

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
