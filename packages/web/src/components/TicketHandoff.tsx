import MarkdownEditor from "./MarkdownEditor.js";
import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { appliesTo, artifactLimit, fieldDisplayColor, fieldDisplayIcon, fieldKey, type FieldDefinition, type FieldSettings,
  type FlowistryClient, type Ticket, type TicketArtifact } from "@flowistry/core";
import { apiFetch } from "../apiFetch.js";
import { displayValue, FieldInput, parseFieldDraftRaw, type Draft } from "./FieldInputs.js";
import { FieldValue } from "./FieldValue.js";
import { ZoomableImage } from "./ImageLightbox.js";
import { CheckIcon, ChevronDownIcon, DownloadIcon, EyeIcon, FileCodeIcon, FileIcon, FileTextIcon, ImageFileIcon,
  InfoIcon, LockIcon, PackageIcon, PlusIcon, RenameIcon, TrashIcon, UploadIcon } from "./icons.js";
import { apiErrorMessage, btnDangerSolid, btnPrimary, btnSecondary, formatRelative, inputCls, textareaCls, Loading } from "./ui.js";
import Alert from "./Alert.js";
import FieldGroupAccordion from "./FieldGroupAccordion.js";
import FileDropzone from "./FileDropzone.js";
import CommentBody from "./CommentBody.js";
import Link from "./Link.js";
import Modal from "./Modal.js";
import Popover, { type PopoverPosition } from "./Popover.js";
import { StatusIcon } from "./StatusIcon.js";
import Tooltip from "./Tooltip.js";
import type { DraftImages } from "./useDescriptionImages.js";

type Api = ReturnType<FlowistryClient["tickets"]>;
type RunPath = (pipeline: string, run: string) => string;
const card = "min-w-0 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm sm:p-5 dark:border-neutral-800 dark:bg-neutral-900";
const muted = "text-xs text-slate-500 dark:text-neutral-400";
const action = "inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-500/10";
const size = (n: number) => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KiB` : `${(n / 1048576).toFixed(1)} MiB`;

function Author({ item, runPath }: { item: TicketArtifact; runPath: RunPath }) {
  const initial = item.authorName.trim().slice(0, 1).toUpperCase() || "?";
  const runUrl = item.pipelineId !== null && item.runId !== null ? runPath(item.pipelineId, item.runId) : null;
  const viaRun = runUrl !== null;
  return <span className="inline-flex min-w-0 items-center gap-1.5">
    <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-semibold ${
      viaRun ? "bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-200"
        : "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200"}`}>{initial}</span>
    <span className="min-w-0 truncate">
      {runUrl !== null
        ? <Link className="font-medium text-slate-700 hover:text-indigo-600 hover:underline dark:text-neutral-200 dark:hover:text-indigo-300" to={runUrl}>{item.authorName}</Link>
        : <span className="font-medium text-slate-700 dark:text-neutral-200">{item.authorName}</span>}
      <span className="text-slate-400 dark:text-neutral-500">, </span>
      <time dateTime={item.createdAt} title={new Date(item.createdAt).toLocaleString()}>{formatRelative(item.createdAt)}</time>
    </span>
  </span>;
}

interface Props {
  api: Api; ticket: Ticket; canWrite: boolean; reload: () => void; runPath: RunPath;
  settings: FieldSettings | undefined; artifacts: TicketArtifact[]; sidebar?: boolean;
}

/** The pending draft parsed for display in field previews, falling back to the raw text. */
function previewFieldValue(field: FieldDefinition, raw: string | undefined, saved: unknown): unknown {
  if (raw === undefined) return saved;
  if (raw === "") return null;
  try {
    const parsed = parseFieldDraftRaw(field, raw);
    return typeof parsed === "number" && !Number.isFinite(parsed) ? raw : parsed;
  } catch { return raw; }
}

export function TicketFields({ api, ticket, settings, artifacts, sidebar = false, canWrite, reload, draft, onChange, dirty,
  editBlockedReason, images }: Props & {
  draft: Draft; onChange: (key: string, value: string) => void; dirty: boolean; editBlockedReason?: string | undefined;
  images?: DraftImages | undefined;
}) {
  const [creating, setCreating] = useState(false);
  const [key, setKey] = useState("");
  const [raw, setRaw] = useState("");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expandedOverrides, setExpandedOverrides] = useState<Record<string, boolean>>({});
  const [editingKey, setEditingKey] = useState<string | null>(null);
  useEffect(() => { setEditingKey(null); }, [ticket.fieldRevision]);
  if (!settings) return null;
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
      const meta = settings.groups.find(g => g.name === name) ?? { name, description: "", icon: "clipboard-check" as const, color: "slate" as const, sidebar: false, collapsed: false };
      const expanded = expandedOverrides[name] ?? !meta.collapsed;
      return <FieldGroupAccordion key={name} group={meta} expanded={expanded}
        onToggle={() => setExpandedOverrides(current => ({ ...current, [name]: !expanded }))}
        countLabel={`${fields.length} field${fields.length === 1 ? "" : "s"}`}
        className={sidebar ? "text-sm" : undefined}>
        <dl className="space-y-2.5 pt-2 pb-1">{fields.map(f => {
          const v = ticket.fields?.[f.key];
          const isFile = f.type === "artifact" || f.type === "artifacts";
          const readOnlyReason = !f.human
            ? "People can't edit this field. Turn on “People can edit” in field settings to allow it."
            : !canWrite
              ? editBlockedReason ?? "You don't have permission to edit tickets in this project."
              : undefined;
          const editable = readOnlyReason === undefined;
          const editing = editable && editingKey === f.key;
          const rawValue = draft[f.key] ?? displayValue(v, f.type === "json");
          const preview = previewFieldValue(f, draft[f.key], v);
          return <div key={f.key}
            className={`min-w-0 rounded-lg border px-3 py-2.5 text-sm shadow-xs transition-colors dark:shadow-none ${
              editing
                ? "border-indigo-300 bg-white ring-2 ring-indigo-500/10 dark:border-indigo-500/50 dark:bg-neutral-900"
                : "border-slate-200/90 bg-white hover:border-slate-300 dark:border-neutral-800 dark:bg-neutral-900/75 dark:hover:border-neutral-700"}`}>
            <dt className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="grid size-6 shrink-0 place-items-center rounded-md bg-slate-50 ring-1 ring-slate-200/80 dark:bg-neutral-800/80 dark:ring-neutral-700/80">
                <StatusIcon name={fieldDisplayIcon(f)} color={fieldDisplayColor(f)} className="size-3.5 shrink-0" />
              </span>
              <span className={`${muted} inline-flex min-w-0 flex-wrap items-center gap-1.5 break-words font-medium`}>
                <span title={`${f.key}${f.description ? `: ${f.description}` : ""}`}>{f.label}{f.required && " *"}</span>
                {readOnlyReason !== undefined && <Tooltip title="Can't edit this field" description={readOnlyReason} className="inline-flex shrink-0">
                  <span tabIndex={0} role="img" aria-label={`Locked: ${readOnlyReason}`}
                    className="grid size-5 cursor-help place-items-center rounded-md text-slate-400 outline-none transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-neutral-500 dark:hover:bg-white/10 dark:hover:text-neutral-300">
                    <LockIcon aria-hidden="true" className="size-3.5" />
                  </span>
                </Tooltip>}
              </span>
              {editable && <button type="button" aria-expanded={editing}
                aria-label={editing ? `Preview ${f.label}` : `Edit ${f.label}`}
                className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
                onClick={() => setEditingKey(editing ? null : f.key)}>
                {editing ? <EyeIcon aria-hidden="true" className="size-3.5" /> : <RenameIcon aria-hidden="true" className="size-3.5" />}
                {editing ? "Preview" : "Edit"}
              </button>}
            </dt>
            <dd className="mt-1 min-w-0 pl-8 [overflow-wrap:anywhere]">
              {editing
                ? <div className="space-y-1.5">
                    <FieldInput inline field={f} value={rawValue} artifacts={artifacts} images={images}
                      change={raw => onChange(f.key, raw)} />
                    {f.type === "markdown" && rawValue && <CommentBody text={rawValue} />}
                    {f.type === "url" && /^https?:\/\//i.test(rawValue) && <a className={action} href={rawValue} target="_blank" rel="noreferrer">Open link</a>}
                    {isFile && artifacts.filter(a => f.type === "artifact" ? a.id === rawValue : rawValue.includes(a.id)).map(a =>
                      <a key={a.id} className={action} href={`#artifact-${a.id}`}>
                        {a.key}
                        <span className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-slate-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">v{a.version}</span>
                      </a>)}
                  </div>
                : <div className="text-[13px] leading-5"><FieldValue field={f} value={preview} artifacts={artifacts} /></div>}
              {f.description && <p className={`${muted} mt-2 flex items-start gap-1.5`}>
                <InfoIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{f.description}</span>
              </p>}
            </dd>
          </div>;
        })}</dl>
      </FieldGroupAccordion>;
    })}
    {settings.dynamic && !sidebar && canWrite && !dirty && <button className={action} onClick={() => {
      setCreating(true); setKey(""); setRaw(""); setRevision(ticket.fieldRevision ?? 0); setError("");
    }}><PlusIcon className="size-4" />Add dynamic field</button>}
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
  </>;
}

const artifactAction = "grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-neutral-400 dark:hover:bg-white/10 dark:hover:text-indigo-300";
const artifactDangerAction = `${artifactAction} hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400`;

function artifactVisual(item: TicketArtifact): { Icon: LucideIcon; tone: string } {
  const name = item.name.toLowerCase();
  if (item.contentType.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/.test(name))
    return { Icon: ImageFileIcon, tone: "bg-violet-50 text-violet-600 ring-violet-200/70 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/20" };
  if (/\.(md|markdown|txt|csv|log)$/.test(name))
    return { Icon: FileTextIcon, tone: "bg-sky-50 text-sky-600 ring-sky-200/70 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-500/20" };
  if (/\.(json|ya?ml|xml|ts|tsx|js|jsx|py|go|rs|sh|bash|css|html)$/.test(name))
    return { Icon: FileCodeIcon, tone: "bg-emerald-50 text-emerald-600 ring-emerald-200/70 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/20" };
  return { Icon: FileIcon, tone: "bg-slate-100 text-slate-500 ring-slate-200/70 dark:bg-neutral-800 dark:text-neutral-400 dark:ring-neutral-700" };
}

function ArtifactVersionPicker({ artifactKey, versions, current, onSelect }: {
  artifactKey: string; versions: TicketArtifact[]; current: TicketArtifact; onSelect: (id: string) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<PopoverPosition | null>(null);
  const badge = "inline-flex h-6 shrink-0 items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 font-mono text-[10px] font-medium leading-none text-slate-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300";
  if (versions.length <= 1) return <span className={badge}>v{current.version}</span>;
  function toggle() {
    if (open) { setOpen(false); return; }
    const rect = trigger.current?.getBoundingClientRect();
    if (rect === undefined) return;
    const width = 224;
    const estimatedHeight = Math.min(versions.length, 8) * 34 + 16;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const openUp = rect.bottom + 6 + estimatedHeight > window.innerHeight - 8 && rect.top > estimatedHeight + 14;
    setPosition(openUp ? { left, bottom: window.innerHeight - rect.top + 6 } : { left, top: rect.bottom + 6 });
    setOpen(true);
  }
  return <>
    <button ref={trigger} type="button" aria-haspopup="menu" aria-expanded={open}
      aria-label={`Version of ${artifactKey}`} title="Switch version" onClick={toggle}
      className={`${badge} cursor-pointer transition-colors hover:border-slate-300 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:hover:border-neutral-600 dark:hover:bg-neutral-700`}>
      v{current.version}
      <ChevronDownIcon aria-hidden="true" className="ml-1 size-3" />
    </button>
    <Popover open={open} position={position} anchorRef={trigger} panelRef={panel}
      onClose={() => setOpen(false)} className="w-56 p-1">
      <div role="menu" aria-label={`Versions of ${artifactKey}`} className="space-y-0.5">
        {versions.map((version, index) => {
          const selected = version.id === current.id;
          return <button key={version.id} type="button" role="menuitemradio" aria-checked={selected}
            onClick={() => { onSelect(version.id); setOpen(false); }}
            className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
              selected ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                : "text-slate-700 hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-800"}`}>
            <span className="font-mono font-medium">v{version.version}</span>
            {index === 0 && <span className="rounded-full border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium leading-none text-slate-500 dark:border-neutral-700 dark:text-neutral-400">latest</span>}
            <span className="ml-auto shrink-0 text-[11px] text-slate-400 dark:text-neutral-500">{formatRelative(version.createdAt)}</span>
            {selected && <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />}
          </button>;
        })}
      </div>
    </Popover>
  </>;
}

function ArtifactGroup({ artifactKey, versions, current, canWrite, base, runPath, onSelectVersion, onPreview, onUpload, onDelete }: {
  artifactKey: string; versions: TicketArtifact[]; current: TicketArtifact; canWrite: boolean; base: string; runPath: RunPath;
  onSelectVersion: (id: string) => void; onPreview: (item: TicketArtifact) => void;
  onUpload: (key: string) => void; onDelete: (item: TicketArtifact) => void;
}) {
  const { Icon, tone } = artifactVisual(current);
  return <div className="relative rounded-lg border border-slate-200/80 bg-slate-50/50 px-3 py-2.5 transition-colors hover:border-slate-300 hover:bg-white dark:border-neutral-800 dark:bg-neutral-950/30 dark:hover:border-neutral-700 dark:hover:bg-neutral-900/60">
    {versions.map(version => <span key={version.id} id={`artifact-${version.id}`} aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-1/2 h-0 scroll-mt-24" />)}
    <div className="flex flex-wrap items-start gap-3">
      <span className={`grid size-9 shrink-0 place-items-center rounded-lg ring-1 ring-inset ${tone}`}>
        <Icon aria-hidden="true" className="size-4.5" />
      </span>
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <button type="button" onClick={() => onPreview(current)} title={`Open ${artifactKey}`}
            className="max-w-full cursor-pointer truncate text-left text-sm font-medium text-slate-900 hover:text-indigo-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-neutral-100 dark:hover:text-indigo-300">
            {artifactKey}
          </button>
          <ArtifactVersionPicker artifactKey={artifactKey} versions={versions} current={current} onSelect={onSelectVersion} />
        </div>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-neutral-400">
          {current.name !== artifactKey && <span className="min-w-0 max-w-[22rem] truncate" title={current.name}>{current.name}</span>}
          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] tabular-nums text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">{size(current.size)}</span>
          <Author item={current} runPath={runPath} />
        </div>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        <button type="button" className={artifactAction} title="Details" aria-label={`Details for ${artifactKey} version ${current.version}`}
          onClick={() => onPreview(current)}>
          <EyeIcon aria-hidden="true" className="size-4" />
        </button>
        <a className={artifactAction} href={`${base}/${current.id}`} download={current.name} title="Download" aria-label={`Download ${current.name}`}>
          <DownloadIcon aria-hidden="true" className="size-4" />
        </a>
        {canWrite && <button type="button" className={artifactAction} title="Upload new version" aria-label={`Upload new version of ${artifactKey}`}
          onClick={() => onUpload(artifactKey)}>
          <UploadIcon aria-hidden="true" className="size-4" />
        </button>}
        {canWrite && <button type="button" className={artifactDangerAction} title="Delete version" aria-label={`Delete ${artifactKey} version ${current.version}`}
          onClick={() => onDelete(current)}>
          <TrashIcon aria-hidden="true" className="size-4" />
        </button>}
      </div>
    </div>
  </div>;
}

export function Artifacts({ api, ticket, canWrite, artifacts, reload, runPath, base, error }: Omit<Props, "settings"> & {
  base: string; error: string | null;
}) {
  const [upload, setUpload] = useState<{ key?: string } | null>(null);
  const [preview, setPreview] = useState<TicketArtifact>();
  const [removing, setRemoving] = useState<TicketArtifact>();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [selectedVersions, setSelectedVersions] = useState<Record<string, string>>({});
  useEffect(() => {
    function syncArtifactHash() {
      const match = /^#artifact-([0-9a-f-]+)$/i.exec(window.location.hash);
      if (!match) return;
      const target = artifacts.find(item => item.id.toLowerCase() === match[1]!.toLowerCase());
      if (!target) return;
      setSelectedVersions(prev => prev[target.key] === target.id ? prev : { ...prev, [target.key]: target.id });
      window.requestAnimationFrame(() => {
        document.getElementById(`artifact-${target.id}`)?.scrollIntoView({ block: "center" });
      });
    }
    syncArtifactHash();
    window.addEventListener("hashchange", syncArtifactHash);
    return () => window.removeEventListener("hashchange", syncArtifactHash);
  }, [artifacts]);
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
      <h2 className="flex items-center gap-2 font-semibold">
        <PackageIcon aria-hidden="true" className="size-4" />
        Artifacts
        {groups.size > 0 && <span className="rounded-full bg-slate-100 px-1.5 py-px text-[11px] font-medium tabular-nums text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">{groups.size}</span>}
      </h2>
      {canWrite && <button type="button" onClick={() => setUpload({})}
        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:border-neutral-600 dark:hover:bg-neutral-800">
        <PlusIcon aria-hidden="true" className="size-3.5" />Upload
      </button>}
    </div>
    {error ? <div className="mt-3"><Alert variant="error">{error}</Alert></div>
      : groups.size === 0 && <div className="mt-3 rounded-lg border border-dashed border-slate-200 px-4 py-5 text-center dark:border-neutral-800">
        <p className={muted}>No artifacts yet. Upload a file or publish one from a pipeline.</p>
      </div>}
    {groups.size > 0 && <div className="mt-3 space-y-2">
      {[...groups].map(([key, versions]) => {
        const current = versions.find(item => item.id === selectedVersions[key]) ?? versions[0]!;
        return <ArtifactGroup key={key} artifactKey={key} versions={versions} current={current}
          canWrite={canWrite} base={base} runPath={runPath}
          onSelectVersion={id => setSelectedVersions(prev => ({ ...prev, [key]: id }))}
          onPreview={setPreview} onUpload={nextKey => setUpload({ key: nextKey })}
          onDelete={item => { setDeleteError(""); setRemoving(item); }} />;
      })}
    </div>}
    {upload !== null && <ArtifactUploadDialog api={api} number={ticket.number} fixedKey={upload.key}
      close={() => setUpload(null)}
      reload={uploadedKey => {
        if (uploadedKey !== undefined) setSelectedVersions(prev => {
          if (!(uploadedKey in prev)) return prev;
          const next = { ...prev };
          delete next[uploadedKey];
          return next;
        });
        reload();
      }} />}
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
          <p className={`${muted} flex flex-wrap items-center gap-1.5`}>
            {removing.key !== removing.name && <span className="font-mono">{removing.key}</span>}
            <span className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-slate-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">v{removing.version}</span>
            <span className="tabular-nums">{size(removing.size)}</span>
          </p>
        </div>
      </div>
      {deleteError && <div className="mt-3"><Alert variant="error">{deleteError}</Alert></div>}
    </Modal>}
  </section>;
}

function artifactKeyFromName(name: string): string {
  return name.replace(/[^\w.-]+/g, "-").replace(/^[^a-zA-Z0-9]+/, "").slice(0, 120);
}

function ArtifactUploadDialog({ api, number, fixedKey, close, reload }: {
  api: Api; number: number; fixedKey?: string | undefined; close: () => void; reload: (key?: string) => void;
}) {
  const [file, setFile] = useState<File>();
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = fixedKey ?? (file === undefined ? "" : artifactKeyFromName(file.name));
  const keyValid = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(key);
  const uploadingVersion = fixedKey !== undefined;
  async function publish() {
    if (!file || !keyValid) return;
    setBusy(true); setError("");
    try {
      if (file.size > artifactLimit) throw new Error("Choose a file no larger than 50 MiB.");
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(new Error("Unable to read file."));
        reader.readAsDataURL(file);
      });
      await api.uploadArtifact(number, { data, key, name: file.name, description, contentType: file.type || "application/octet-stream" });
      reload(key); close();
    } catch (e) { setError(apiErrorMessage(e)); setBusy(false); }
  }
  return <Modal title={uploadingVersion ? "Upload new version" : "Upload artifact"} width="max-w-2xl"
    description={uploadingVersion
      ? `Upload a new version of “${fixedKey}”. Maximum file size: 50 MiB.`
      : "Upload a file to this ticket. The artifact key is derived from the file name; the same name publishes a new version. Maximum file size: 50 MiB."}
    onClose={() => { if (!busy) close(); }} footer={<><button className={btnSecondary} disabled={busy} onClick={close}>Cancel</button>
      <button className={btnPrimary} disabled={busy || !file || !keyValid} onClick={publish}>
        {busy ? "Uploading…" : uploadingVersion ? "Upload new version" : "Upload"}
      </button></>}>
    <div className="space-y-4 text-sm">
      <div>
        <FileDropzone label="Artifact file"
          prompt="Drop a file here or click to browse"
          activePrompt="Drop file to upload"
          hint="Any file type, up to 50 MiB"
          maxSize={artifactLimit}
          disabled={busy} busy={busy} busyLabel="Uploading…"
          fileName={file?.name} fileSize={file?.size}
          onFile={chosen => { setFile(chosen); setError(""); }}
          onClear={file !== undefined ? () => { setFile(undefined); setError(""); } : undefined}
          clearLabel="Remove file" />
        {file !== undefined && !keyValid && <p role="alert" className="mt-1.5 text-xs text-red-600 dark:text-red-400">
          The file name must start with a letter or digit.
        </p>}
      </div>
      <div>Description
        <div className="mt-1.5"><MarkdownEditor label="Description" body={description}
          limit={1000} onChange={setDescription} /></div></div>
      {error && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}

function ArtifactPreview({ item, url, close }: { item: TicketArtifact; url: string; close: () => void }) {
  return <Modal title={`${item.key} v${item.version}`}
    description={<span className="flex flex-wrap items-center gap-x-2">
      {item.name !== item.key && <span>{item.name}</span>}
      <span>{size(item.size)}</span>
      <span>{new Date(item.createdAt).toLocaleString()}</span>
    </span>}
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
      {image ? <ZoomableImage src={image} alt={item.name}
          imgClassName="max-h-[30rem] max-w-full object-contain" /> : error ? <p>{error}</p> : text
        ? <pre className="max-h-96 overflow-auto rounded-lg bg-slate-50 p-3 text-xs dark:bg-neutral-950">{text}</pre> : <Loading label="Opening preview…" />}
      <p className={`${muted} flex flex-wrap items-center gap-1.5`}>SHA-256 <code className="break-all">{item.checksum}</code></p>
      {Object.keys(item.metadata).length > 0 && <pre className="overflow-auto text-xs">{displayValue(item.metadata)}</pre>}
  </div>;
}
