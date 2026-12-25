import MarkdownEditor from "../components/MarkdownEditor.js";
import { useMemo, useState } from "react";
import {
  grants, MEMORY_KIND_LABELS, MEMORY_KIND_SECTIONS, memoryKinds,
  type AuthContext, type MemoryEntry, type MemoryKind, type FlowistryClient, type Organization, type Project,
} from "@flowistry/core";
import { paths } from "../router.js";
import { useResource } from "../useResource.js";
import Alert from "../components/Alert.js";
import Modal from "../components/Modal.js";
import PageHeader from "../components/PageHeader.js";
import { BookOpenIcon, PlusIcon, ShieldCheckIcon, TrashIcon } from "../components/icons.js";
import { apiErrorMessage, btnDangerSolid, btnPrimary, btnSecondary, inputCls, Loading } from "../components/ui.js";

interface Props { client: FlowistryClient; ctx: AuthContext; org: Organization; project: Project; }

/** Kinds in the order the page lists them: facts first, episodes last. */
const ORDER: readonly MemoryKind[] = ["fact", "process", "done", "conventions", "architecture", "decision", "glossary", "episode"];

const DAY_MS = 86_400_000;
const staleOn = (entry: MemoryEntry): boolean =>
  new Date(entry.verifiedAt).getTime() + entry.ttlDays * DAY_MS < Date.now();

const shortDate = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

/**
 * Project memory: the facts and pages pipelines ask for by key. Structured on purpose — a fact has
 * a value, a page has the sections its kind declares — so a run can read a field rather than parse
 * prose, and can see how long ago it was confirmed.
 */
export default function MemoryPage({ client, ctx, org, project }: Props) {
  const canWrite = grants(ctx.permissions, "project:write");
  const memory = useMemo(() => client.memory(org.slug, project.id), [client, org.slug, project.slug]);
  const list = useResource(() => memory.list(), [memory]);
  const entries = list.data ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState<MemoryKind | null>(null);
  const selected = entries.find(entry => entry.id === selectedId) ?? entries[0];

  return <>
    <PageHeader icon={BookOpenIcon}
      crumbs={[{ label: org.name, to: paths.org(org.slug) }, { label: "Products", to: paths.org(org.slug, "projects") }, { label: project.productName, to: paths.product(org.slug, project.productSlug) },
    { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) }, { label: "Memory" }]}
      title="Memory" subtitle={`${project.name} — what pipelines know before they run`} />
    {list.error !== null ? <div className="px-4 py-6 sm:px-8"><Alert variant="error">{list.error}</Alert></div>
      : !list.data ? <Loading />
        : <div className="grid items-start gap-5 px-4 py-6 sm:px-8 xl:grid-cols-[20rem_minmax(0,1fr)]">
          <aside className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-neutral-800 dark:bg-neutral-900 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto">
            {ORDER.map(kind => {
              const rows = entries.filter(entry => entry.kind === kind);
              if (rows.length === 0 && kind !== "fact") return null;
              return <section key={kind} className="py-1">
                <div className="flex items-center gap-1 px-1.5">
                  <p className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-neutral-500">
                    {MEMORY_KIND_LABELS[kind]}</p>
                  {canWrite && kind !== "episode" && <button type="button" title={`Add ${MEMORY_KIND_LABELS[kind].toLowerCase()}`}
                    aria-label={`Add ${MEMORY_KIND_LABELS[kind].toLowerCase()}`}
                    className="grid size-5 cursor-pointer place-items-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-neutral-800 dark:hover:text-indigo-300"
                    onClick={() => setCreating(kind)}><PlusIcon className="size-3" /></button>}
                </div>
                {rows.length === 0
                  ? <p className="px-1.5 py-1 text-[11px] italic text-slate-400 dark:text-neutral-500">No facts yet</p>
                  : <ul className="mt-0.5 space-y-0.5">
                    {rows.map(entry => <li key={entry.id}>
                      <button type="button" onClick={() => setSelectedId(entry.id)}
                        className={`flex w-full cursor-pointer items-baseline gap-2 rounded-md px-1.5 py-1.5 text-left text-xs transition-colors ${
                          selected?.id === entry.id
                            ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300"
                            : "text-slate-700 hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-800"}`}>
                        <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                        {staleOn(entry) && <span className="shrink-0 rounded bg-amber-50 px-1 py-px text-[9px] font-medium uppercase text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">stale</span>}
                        {entry.status !== "active" && <span className="shrink-0 rounded bg-slate-100 px-1 py-px text-[9px] uppercase text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">{entry.status}</span>}
                      </button>
                    </li>)}
                  </ul>}
              </section>;
            })}
          </aside>
          {selected === undefined
            ? <p className="text-sm text-slate-500 dark:text-neutral-400">No memory entries yet.</p>
            : <EntryEditor key={selected.id} entry={selected} memory={memory} canWrite={canWrite}
                onSaved={list.reload} onDeleted={() => { setSelectedId(null); list.reload(); }} />}
        </div>}
    {creating !== null && <NewEntry memory={memory} kind={creating}
      onClose={() => setCreating(null)}
      onCreated={entry => { setCreating(null); setSelectedId(entry.id); list.reload(); }} />}
  </>;
}

/** The editor for one entry: its summary, value or sections, and how long it stays trusted. */
function EntryEditor({ entry, memory, canWrite, onSaved, onDeleted }: {
  entry: MemoryEntry; memory: ReturnType<FlowistryClient["memory"]>; canWrite: boolean;
  onSaved: () => void; onDeleted: () => void;
}) {
  const [title, setTitle] = useState(entry.title);
  const [summary, setSummary] = useState(entry.summary);
  const [value, setValue] = useState(entry.value ?? "");
  const [sections, setSections] = useState<Record<string, string>>(() => ({ ...entry.sections }));
  const [ttlDays, setTtlDays] = useState(entry.ttlDays.toString());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const sectionsOf = MEMORY_KIND_SECTIONS[entry.kind];

  async function save(verify: boolean) {
    setBusy(true); setError("");
    try {
      const ttl = Number(ttlDays);
      await memory.update(entry.id, {
        title: title.trim() || entry.title, summary,
        ...(entry.kind === "fact" ? { value } : { sections }),
        ...(Number.isFinite(ttl) && ttl >= 1 ? { ttlDays: Math.min(3650, Math.round(ttl)) } : {}),
        ...(verify ? { verify: true } : {}),
      });
      onSaved();
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true); setError("");
    try { await memory.remove(entry.id); setConfirmDelete(false); onDeleted(); }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  return <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-neutral-500">
          {MEMORY_KIND_LABELS[entry.kind]}
          <code className="ml-2 rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] normal-case tracking-normal text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">
            {entry.key}</code>
        </p>
        <input aria-label="Title" className={`${inputCls} mt-2 text-base font-semibold`} maxLength={120}
          disabled={!canWrite || busy} value={title} onChange={e => setTitle(e.target.value)} />
      </div>
      <span title="Last time a human confirmed this is still true"
        className={`inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-medium ${
          staleOn(entry)
            ? "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
            : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"}`}>
        <ShieldCheckIcon aria-hidden="true" className="size-3.5" />
        {staleOn(entry) ? "stale since" : "verified"} {shortDate(entry.verifiedAt)}
      </span>
    </div>

    <div className="mt-4 space-y-4">
      <div className="text-sm">Summary
        <div className="mt-1"><MarkdownEditor label="Summary" limit={600} busy={!canWrite || busy}
          placeholder="One or two lines a model can read on its own." body={summary} onChange={setSummary} /></div></div>

      {entry.kind === "fact"
        ? <div className="text-sm">Value
            <div className="mt-1"><MarkdownEditor label="Value" limit={4000} busy={!canWrite || busy}
              placeholder="The fact itself — e.g. `pnpm test`." body={value} onChange={setValue} /></div></div>
        : sectionsOf.map(section => <div key={section} className="text-sm">{section}
            <div className="mt-1"><MarkdownEditor label={section} limit={8000} busy={!canWrite || busy}
              body={sections[section] ?? ""} onChange={text => setSections(current => ({ ...current, [section]: text }))} /></div></div>)}

      <div className="flex flex-wrap items-end gap-3">
        <label className="block w-40 text-sm">Trust for <span className="text-slate-400 dark:text-neutral-500">(days)</span>
          <input className={`${inputCls} mt-1`} type="number" min={1} max={3650} disabled={!canWrite || busy}
            value={ttlDays} onChange={e => setTtlDays(e.target.value)} /></label>
        <p className="pb-2 text-xs text-slate-500 dark:text-neutral-400">
          After that, a pipeline that requires this entry refuses to run until it is verified again.</p>
      </div>

      {error !== "" && <Alert variant="error">{error}</Alert>}

      {canWrite && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-neutral-800">
        <button className={btnDangerSolid} disabled={busy} onClick={() => setConfirmDelete(true)}>
          <TrashIcon aria-hidden="true" className="size-4" />Delete</button>
        <span className="flex-1" />
        <button className={btnSecondary} disabled={busy} onClick={() => void save(false)}>Save</button>
        <button className={btnPrimary} disabled={busy} onClick={() => void save(true)}>
          {busy ? "Saving…" : "Save & verify"}</button>
      </div>}
    </div>

    {confirmDelete && <Modal title="Delete memory entry" onClose={() => { if (!busy) setConfirmDelete(false); }}
      footer={<><button className={btnSecondary} disabled={busy} onClick={() => setConfirmDelete(false)}>Cancel</button>
        <button className={btnDangerSolid} disabled={busy} onClick={() => void remove()}>{busy ? "Deleting…" : "Delete"}</button></>}>
      <p>Deleting “{entry.title}” removes it from every pipeline that asks for <code className="font-mono">{entry.key}</code>.
        Those runs will fail until the entry is recreated.</p>
    </Modal>}
  </section>;
}

/** Creates a new entry of one kind; the key is what pipelines will ask for. */
function NewEntry({ memory, kind, onClose, onCreated }: {
  memory: ReturnType<FlowistryClient["memory"]>; kind: MemoryKind;
  onClose: () => void; onCreated: (entry: MemoryEntry) => void;
}) {
  const [title, setTitle] = useState("");
  const [key, setKey] = useState("");
  const [summary, setSummary] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inferred = key.trim() !== "" ? key.trim() : title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  async function create() {
    setBusy(true); setError("");
    try {
      const sections = Object.fromEntries(MEMORY_KIND_SECTIONS[kind].map(section => [section, ""]));
      const entry = await memory.create({
        kind, key: inferred, title: title.trim(),
        ...(summary.trim() === "" ? {} : { summary: summary.trim() }),
        ...(kind === "fact" ? { value: "" } : { sections }),
      });
      onCreated(entry);
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  return <Modal title={`New ${MEMORY_KIND_LABELS[kind].replace(/s$/, "").toLowerCase()}`} onClose={onClose}
    footer={<><button className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy || title.trim() === "" || inferred === ""}
        onClick={() => void create()}>{busy ? "Creating…" : "Create"}</button></>}>
    <div className="space-y-3">
      <label className="block text-sm">Title
        <input className={`${inputCls} mt-1`} maxLength={120} autoFocus value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label className="block text-sm">Key
        <input className={`${inputCls} mt-1 font-mono text-xs`} maxLength={80} placeholder="what pipelines ask for"
          value={key} onChange={e => setKey(e.target.value)} /></label>
      <p className="-mt-1 text-xs text-slate-500 dark:text-neutral-400">
        Saved as <code className="font-mono">{inferred || "…"}</code> — pipelines reference this key.</p>
      <div className="text-sm">Summary
        <div className="mt-1"><MarkdownEditor label="Summary" limit={600} body={summary} onChange={setSummary} /></div></div>
      {error !== "" && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}
