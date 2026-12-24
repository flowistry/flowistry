import MarkdownField from "./MarkdownField.js";
import { useEffect, useState } from "react";
import { appliesTo, artifactLimit, fieldKey, validFieldValue, type FieldDefinition, type FieldSettings, type FieldValues, type FlowistryClient,
  type Ticket, type TicketArtifact, type TicketAuthor } from "@flowistry/core";
import { useResource } from "../useResource.js";
import { apiFetch } from "../apiFetch.js";
import { displayValue, FieldInput, type Draft } from "./FieldInputs.js";
import { FieldValue } from "./FieldValue.js";
import { Select } from "./Select.js";
import { StatusIcon } from "./StatusIcon.js";
import { FileIcon, HistoryIcon, PackageIcon, PlusIcon, TrashIcon } from "./icons.js";
import { apiErrorMessage, btnDangerSolid, btnPrimary, btnSecondary, formatRelative, inputCls, textareaCls, Loading } from "./ui.js";
import Alert from "./Alert.js";
import CommentBody from "./CommentBody.js";
import Link from "./Link.js";
import Modal from "./Modal.js";

type Api = ReturnType<FlowistryClient["tickets"]>;
type RunPath = (pipeline: string, run: string) => string;
const card = "min-w-0 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm sm:p-5 dark:border-neutral-800 dark:bg-neutral-900";
const muted = "text-xs text-slate-500 dark:text-neutral-400";
const action = "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-500/10";
const size = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KiB` : `${(n / 1048576).toFixed(1)} MiB`;

function Author({ item, runPath }: { item: TicketAuthor; runPath: RunPath }) {
  return item.pipelineId && item.runId ? <Link className="text-indigo-600 hover:underline dark:text-indigo-400"
    to={runPath(item.pipelineId, item.runId)}>{item.authorName}</Link> : <>{item.authorName}</>;
}

interface Props {
  api: Api; ticket: Ticket; canWrite: boolean; reload: () => void; runPath: RunPath;
  settings: FieldSettings | undefined; artifacts: TicketArtifact[]; sidebar?: boolean;
}

export function TicketFields({ api, ticket, settings, artifacts, sidebar = false, canWrite, reload, runPath, draft, onChange, dirty }: Props & {
  draft: Draft; onChange: (key: string, value: string) => void; dirty: boolean;
}) {
  const [creating, setCreating] = useState(false);
  const [key, setKey] = useState("");
  const [raw, setRaw] = useState("");
  const [revision, setRevision] = useState(0);
  const [history, setHistory] = useState(false);
  const [historyGroup, setHistoryGroup] = useState("");
  const [historyField, setHistoryField] = useState("");
  const [historyLimit, setHistoryLimit] = useState(50);
  const [historyError, setHistoryError] = useState("");
  const [restoring, setRestoring] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changes = useResource(() => history ? api.fieldHistory(ticket.number) : Promise.resolve([]), [api, ticket.number, history, ticket.fieldRevision]);
  if (!settings) return null;
  const fieldByKey = new Map(settings.fields.map(field => [field.key, field]));
  const groups = new Map<string, FieldDefinition[]>();
  for (const f of settings.fields) {
    if (!appliesTo(f, ticket)) continue;
    const name = f.group || "Custom fields";
    if ((settings.groups.find(g => g.name === name)?.sidebar ?? false) !== sidebar) continue;
    groups.set(name, [...groups.get(name) ?? [], f]);
  }
  const groupOrder = new Map(settings.groups.map((group, index) => [group.name, index]));
  const orderedGroups = [...groups.entries()].sort((a, b) => {
    const ai = groupOrder.get(a[0]);
    const bi = groupOrder.get(b[0]);
    if (ai === undefined && bi === undefined) return 0;
    if (ai === undefined) return 1;
    if (bi === undefined) return -1;
    return ai - bi;
  });
  const historyGroupOf = (fieldKeyValue: string) => {
    const definition = fieldByKey.get(fieldKeyValue);
    return definition ? definition.group || "Custom fields" : "Deleted fields";
  };
  const historyKeys = [...new Set([
    ...(changes.data ?? []).flatMap(change => Object.keys(change.after)),
    ...settings.fields.map(field => field.key),
  ])];
  const historyGroupNames = [...new Set(historyKeys.map(historyGroupOf))];
  const historyFieldKeys = historyKeys.filter(key => !historyGroup || historyGroupOf(key) === historyGroup);
  const historyEntries = (changes.data ?? []).map(change => ({
    change,
    keys: Object.keys(change.after).filter(key =>
      (!historyField || key === historyField) && (!historyGroup || historyGroupOf(key) === historyGroup)),
  })).filter(entry => entry.keys.length > 0);
  const shownHistoryEntries = historyEntries.slice(0, historyLimit);
  async function restoreField(fieldKeyValue: string, value: unknown) {
    setRestoring(fieldKeyValue); setHistoryError("");
    try {
      await api.setFields(ticket.number, {
        values: { [fieldKeyValue]: value as FieldValues[string] }, expectedRevision: ticket.fieldRevision ?? 0,
      });
      reload();
    } catch (err) { setHistoryError(apiErrorMessage(err)); }
    finally { setRestoring(undefined); }
  }
  async function createField() {
    setBusy(true); setError("");
    try {
      const result = fieldKey.safeParse(key);
      if (!result.success) throw new Error(result.error.issues[0]?.message);
      if (settings?.fields.some(f => f.key === key)) throw new Error("The project already has this key.");
      let value;
      try { value = JSON.parse(raw); } catch { value = raw; }
      if (value == null) throw new Error("Enter an initial value.");
      await api.setFields(ticket.number, { values: { [key]: value }, expectedRevision: revision, create: true });
      setCreating(false); reload();
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }
  return <>
    {orderedGroups.map(([name, fields]) => {
      const meta = settings.groups.find(g => g.name === name);
      return <section key={name} className={sidebar ? "min-w-0 text-sm" : card}>
      <details open={!meta?.collapsed}>
        <summary className="flex cursor-pointer items-center gap-2 break-words font-semibold">
          <StatusIcon name={meta?.icon ?? "clipboard-check"} color={meta?.color ?? "slate"} className="size-4 shrink-0" />
          <span>{name}</span>
        </summary>
        {meta?.description.trim() && <p className={`${muted} mt-1 whitespace-pre-line`}>{meta.description}</p>}
        <dl className="mt-2 divide-y divide-slate-100 dark:divide-neutral-800">{fields.map(f => {
          const v = ticket.fields?.[f.key];
          const isFile = f.type === "artifact" || f.type === "artifacts";
          const editable = canWrite && f.human;
          const rawValue = draft[f.key] ?? displayValue(v, f.type === "json");
          const input = <FieldInput inline field={f} value={rawValue} artifacts={artifacts} change={raw => onChange(f.key, raw)} />;
          return <div key={f.key} className={`min-w-0 space-y-1 py-2.5 ${!sidebar && !["markdown", "json"].includes(f.type) ? "sm:grid sm:grid-cols-[30%_1fr] sm:gap-4 sm:space-y-0" : ""}`}>
            <dt className={`${muted} self-center break-words font-medium`} title={`${f.key} · ${f.description}`}>{f.label}{f.required && " *"}</dt>
            <dd className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
              {editable ? <>
                {f.type === "markdown" ? <>
                  <details open={v == null}><summary className={`${muted} cursor-pointer py-1`}>Markdown source</summary>{input}</details>
                  {rawValue && <CommentBody text={rawValue} />}
                </> : input}
                {f.type === "url" && /^https?:\/\//i.test(rawValue) && <a className={action} href={rawValue} target="_blank" rel="noreferrer">Open link</a>}
                {isFile && artifacts.filter(a => f.type === "artifact" ? a.id === rawValue : rawValue.includes(a.id)).map(a =>
                  <a key={a.id} className={action} href={`#artifact-${a.id}`}>{a.key} · v{a.version}</a>)}
                {f.description && <p className={muted}>{f.description}</p>}
              </> : <FieldValue field={f} value={v} artifacts={artifacts} />}
            </dd>
          </div>;
        })}</dl>
      </details>
    </section>;
    })}
    {settings.dynamic && !sidebar && canWrite && !dirty && !history && <button className={action} onClick={() => {
      setCreating(true); setKey(""); setRaw(""); setRevision(ticket.fieldRevision ?? 0); setError("");
    }}><PlusIcon className="size-4" />Add dynamic field</button>}
    {!sidebar && <div className="mt-1 flex justify-end">
      <button className={action} onClick={() => {
        setHistory(true); setHistoryGroup(""); setHistoryField(""); setHistoryLimit(50); setHistoryError("");
      }}><HistoryIcon className="size-3.5" />History</button>
    </div>}
    {creating && <Modal title="Add dynamic field" description="Creates a project field and sets its first value on this ticket."
      onClose={() => { if (!busy) setCreating(false); }} footer={<><button className={btnSecondary} disabled={busy} onClick={() => setCreating(false)}>Cancel</button>
        <button className={btnPrimary} disabled={!canWrite || !key || !raw || busy} onClick={createField}>{busy ? "Saving…" : "Add field"}</button></>}>
      <div className="space-y-3 text-sm">
        <label className="block">Field key<input autoFocus className={`${inputCls} mt-1 font-mono`} value={key} onChange={e => setKey(e.target.value)} /></label>
        <label className="block">Value<textarea className={`${textareaCls} mt-1`} value={raw} onChange={e => setRaw(e.target.value)} /></label>
        <p className={muted}>Numbers, true, false and JSON are recognized automatically. Quote a number to store it as text.</p>
        {error && <Alert variant="error">{error}</Alert>}
      </div>
    </Modal>}
    {!sidebar && history && <Modal title="Field history" description={`Ticket #${ticket.number}`} width="max-w-3xl" onClose={() => setHistory(false)}>
      <div className="mb-3 grid gap-2 sm:grid-cols-2">
        <Select label="Filter history by group" value={historyGroup}
          options={[{ value: "", label: "All groups" }, ...historyGroupNames.map(name => ({ value: name, label: name }))]}
          onChange={value => {
            setHistoryGroup(value); setHistoryLimit(50);
            if (value && historyGroupOf(historyField) !== value) setHistoryField("");
          }} />
        <Select label="Filter history by field" value={historyField}
          options={[{ value: "", label: "All fields" }, ...historyFieldKeys.map(key => {
            const definition = fieldByKey.get(key);
            return { value: key, label: definition?.label ?? key, caption: key };
          })]}
          onChange={value => { setHistoryField(value); setHistoryLimit(50); }} />
      </div>
      {changes.error && <Alert variant="error">{changes.error}</Alert>}
      {historyError && <div className="mb-3"><Alert variant="error">{historyError}</Alert></div>}
      {changes.data?.length === 0 && <p className={muted}>No changes yet.</p>}
      {changes.data !== undefined && changes.data.length > 0 && historyEntries.length === 0 &&
        <p className={muted}>No field changes match these filters.</p>}
      {shownHistoryEntries.map(({ change: item, keys }) => <article key={item.revision} className="space-y-2 border-t border-slate-200 py-3 text-sm dark:border-neutral-800">
        <p><Author item={item} runPath={runPath} /> <span className={muted}>· {new Date(item.createdAt).toLocaleString()} · Revision {item.revision}</span></p>
        {keys.map(key => {
          const definition = fieldByKey.get(key);
          const before = Object.hasOwn(item.before, key) ? item.before[key] : null;
          const after = item.after[key] ?? null;
          const validRestore = definition !== undefined && (before == null ? !definition.required : validFieldValue(definition, before));
          const restorable = canWrite && !dirty && definition !== undefined && appliesTo(definition, ticket) && validRestore;
          const restoreTitle = !canWrite ? "Restoring requires edit access."
            : dirty ? "Save or discard ticket changes before restoring."
            : definition === undefined ? "This field has been removed."
            : !appliesTo(definition, ticket) ? "This field is archived."
            : !validRestore ? "The earlier value no longer fits this field's current rules."
            : "Restore this value from an earlier revision.";
          return <details key={key} open className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-neutral-950/60">
            <summary className="cursor-pointer text-xs">
              {definition ? <><span className="font-medium">{definition.label}</span> <code className="text-slate-500 dark:text-neutral-400">{key}</code></> : <code>{key}</code>}
            </summary>
            <div className="mt-2 grid gap-2 text-xs [overflow-wrap:anywhere] sm:grid-cols-2">
              <div className="min-w-0"><b>Before</b><div className="mt-1 text-slate-700 dark:text-neutral-200">
                {definition ? <FieldValue field={definition} value={before} artifacts={artifacts} /> : <span>{before == null ? "Not set" : displayValue(before)}</span>}
              </div></div>
              <div className="min-w-0"><div className="flex items-start justify-between gap-2"><b>After</b>
                <button type="button" className={action} disabled={restoring !== undefined || !restorable} title={restoreTitle}
                  onClick={() => void restoreField(key, before)}>{restoring === key ? "Restoring…" : "Restore"}</button></div>
                <div className="mt-1 text-slate-700 dark:text-neutral-200">
                  {definition ? <FieldValue field={definition} value={after} artifacts={artifacts} /> : <span>{after == null ? "Not set" : displayValue(after)}</span>}
                </div></div>
            </div>
          </details>;
        })}
      </article>)}
      {historyEntries.length > shownHistoryEntries.length && <div className="mt-3 flex justify-center">
        <button type="button" className={btnSecondary} onClick={() => setHistoryLimit(limit => limit + 50)}>
          Show older changes ({historyEntries.length - shownHistoryEntries.length} more)
        </button>
      </div>}
    </Modal>}
  </>;
}

export function Artifacts({ api, ticket, canWrite, artifacts, reload, runPath, base, error }: Omit<Props, "settings"> & {
  base: string; error: string | null;
}) {
  const [upload, setUpload] = useState(false);
  const [preview, setPreview] = useState<TicketArtifact>();
  const [removing, setRemoving] = useState<TicketArtifact>();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  async function remove() {
    if (!removing || deleting) return;
    setDeleting(true); setDeleteError("");
    try {
      await api.removeArtifact(ticket.number, removing.id);
      setRemoving(undefined);
      reload();
    } catch (err) { setDeleteError(apiErrorMessage(err)); }
    finally { setDeleting(false); }
  }
  const groups = new Map<string, TicketArtifact[]>();
  for (const item of artifacts) groups.set(item.key, [...groups.get(item.key) ?? [], item]);
  return <section className={card}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 font-semibold"><PackageIcon className="size-4" />Artifacts <span className={muted}>{groups.size}</span></h2>
      {canWrite && <button className={action} onClick={() => setUpload(true)}><PlusIcon className="size-4" />Upload</button>}
    </div>
    {error ? <Alert variant="error">{error}</Alert> : !groups.size && <p className={`mt-2 ${muted}`}>Upload a file or publish one from a pipeline.</p>}
    {[...groups].map(([key, versions]) => {
      const row = (item: TicketArtifact) => <div key={item.id} id={`artifact-${item.id}`} className="flex flex-wrap items-center gap-2 py-2 target:bg-indigo-50 dark:target:bg-indigo-500/10">
        <FileIcon className="size-4 text-slate-400" />
        <div className="min-w-0 flex-1 basis-36">
          <button className="max-w-full cursor-pointer truncate text-left font-medium hover:underline" onClick={() => setPreview(item)}>{key} · v{item.version}</button>
          <p className={`${muted} truncate`} title={item.name}>{item.name} · {size(item.size)}</p>
          <p className={`${muted} truncate`}><Author item={item} runPath={runPath} /> · {formatRelative(item.createdAt)}</p>
        </div>
        <button className={action} onClick={() => setPreview(item)}>Details</button>
        <a className={action} href={`${base}/${item.id}`} download={item.name}>Download</a>
        {canWrite && <button type="button" title="Delete artifact" aria-label={`Delete ${key} version ${item.version}`}
          className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-red-500 dark:text-neutral-400 dark:hover:bg-red-500/10 dark:hover:text-red-400"
          onClick={() => { setDeleteError(""); setRemoving(item); }}>
          <TrashIcon aria-hidden="true" className="size-4" />
        </button>}
      </div>;
      return <div key={key} className="mt-2 border-t border-slate-100 pt-1 dark:border-neutral-800">{row(versions[0]!)}
        {versions.length > 1 && <details className="pl-6"><summary className={`${muted} cursor-pointer`}>Previous versions ({versions.length - 1})</summary>
          {versions.slice(1).map(row)}</details>}</div>;
    })}
    {upload && <ArtifactUploadDialog api={api} number={ticket.number} keys={[...groups.keys()]} close={() => setUpload(false)} reload={reload} />}
    {preview && <ArtifactPreview item={preview} url={`${base}/${preview.id}`} close={() => setPreview(undefined)} />}
    {removing && <Modal title="Delete artifact?" description="This permanently deletes this version from the ticket. Other versions will be kept."
      onClose={() => { if (!deleting) setRemoving(undefined); }}
      footer={<>
        <button type="button" autoFocus className={btnSecondary} disabled={deleting} onClick={() => setRemoving(undefined)}>Cancel</button>
        <button type="button" className={btnDangerSolid} disabled={deleting} onClick={remove}>
          <TrashIcon aria-hidden="true" className="size-4" />{deleting ? "Deleting…" : "Delete artifact"}
        </button>
      </>}>
      <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-neutral-800 dark:bg-neutral-950/60">
        <FileIcon aria-hidden="true" className="size-5 shrink-0 text-slate-500 dark:text-neutral-400" />
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="text-sm font-medium">{removing.name}</p>
          <p className={muted}>{removing.key} · v{removing.version} · {size(removing.size)}</p>
        </div>
      </div>
      {deleteError && <div className="mt-3"><Alert variant="error">{deleteError}</Alert></div>}
    </Modal>}
  </section>;
}

function ArtifactUploadDialog({ api, number, keys, close, reload }: {
  api: Api; number: number; keys: string[]; close: () => void; reload: () => void;
}) {
  const [key, setKey] = useState("");
  const [file, setFile] = useState<File>();
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function publish() {
    if (!file) return;
    setBusy(true); setError("");
    try {
      if (file.size > artifactLimit) throw new Error("Choose a file no larger than 50 MiB.");
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(key)) throw new Error("Use letters, digits, periods, underscores and hyphens for the key.");
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(new Error("Unable to read file."));
        reader.readAsDataURL(file);
      });
      await api.uploadArtifact(number, { data, key, name: file.name, description, contentType: file.type || "application/octet-stream" });
      reload(); close();
    } catch (e) { setError(apiErrorMessage(e)); setBusy(false); }
  }
  return <Modal title="Upload artifact" description="Reuse a key to publish a new version. Maximum file size: 50 MiB."
    onClose={() => { if (!busy) close(); }} footer={<><button className={btnSecondary} disabled={busy} onClick={close}>Cancel</button>
      <button className={btnPrimary} disabled={busy || !file || !key} onClick={publish}>{busy ? "Uploading…" : keys.includes(key) ? "Publish version" : "Upload"}</button></>}>
    <div className="space-y-3 text-sm">
      <label className="block">File<input type="file" className={`${inputCls} mt-1 py-2`} onChange={e => {
        const selected = e.target.files?.[0]; setFile(selected);
        if (selected && !key) setKey(selected.name.replace(/[^\w.-]+/g, "-").replace(/^[^a-zA-Z0-9]+/, "").slice(0, 120));
      }} /></label>
      <label className="block">Artifact key<input list="artifact-keys" className={`${inputCls} mt-1 font-mono`} value={key} onChange={e => setKey(e.target.value)} /></label>
      <datalist id="artifact-keys">{keys.map(k => <option key={k} value={k} />)}</datalist>
      <div>Description<MarkdownField label="Description" className="mt-1" value={description}
        maxLength={1000} onChange={setDescription} /></div>
      {error && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}

function ArtifactPreview({ item, url, close }: { item: TicketArtifact; url: string; close: () => void }) {
  return <Modal title={`${item.key} · v${item.version}`} description={`${item.name} · ${size(item.size)} · ${new Date(item.createdAt).toLocaleString()}`}
    width="max-w-2xl" onClose={close} footer={<a href={url} download={item.name} className={btnPrimary}>Download</a>}>
    <ArtifactContent item={item} url={url} />
  </Modal>;
}

export function ArtifactContent({ item, url }: { item: TicketArtifact; url: string }) {
  const [image, setImage] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let src = "";
    async function load() {
      const type = /\.(png|jpe?g|gif|webp)$/i.exec(item.name)?.[1]?.toLowerCase();
      if (!type && item.size > 512 * 1024) return setError("Download to view the full file.");
      const res = await apiFetch(url, { signal: controller.signal });
      if (!res.ok) throw new Error();
      const bytes = await res.arrayBuffer();
      if (controller.signal.aborted) return;
      if (type) {
        src = URL.createObjectURL(new Blob([bytes], { type: `image/${type === "jpg" ? "jpeg" : type}` }));
        setImage(src);
      } else {
        const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        if (content.includes("\0")) throw new Error();
        setText(content || "Empty file");
      }
    }
    void load().catch(() => { if (!controller.signal.aborted) setError("Preview unavailable. Download to view the file."); });
    return () => { controller.abort(); if (src) URL.revokeObjectURL(src); };
  }, [url, item]);
  return <div className="space-y-3 text-sm [overflow-wrap:anywhere]">
      {item.description && <CommentBody text={item.description} />}
      {image ? <img src={image} alt={item.name} className="max-h-96 max-w-full" /> : error ? <p>{error}</p> : text
        ? <pre className="max-h-96 overflow-auto rounded-lg bg-slate-50 p-3 text-xs dark:bg-neutral-950">{text}</pre> : <Loading label="Opening preview…" />}
      <p className={muted}>SHA-256 · <code>{item.checksum}</code></p>
      {Object.keys(item.metadata).length > 0 && <pre className="overflow-auto text-xs">{displayValue(item.metadata)}</pre>}
  </div>;
}
