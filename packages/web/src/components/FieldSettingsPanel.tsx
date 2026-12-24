import { useMemo, useState } from "react";
import { fieldDefinition, fieldTypes, type FieldDefinition, type FieldSettings, type FieldSettingsMigrations, type FieldUsage,
  type FlowistryClient } from "@flowistry/core";
import { useResource } from "../useResource.js";
import Alert from "./Alert.js";
import Modal from "./Modal.js";
import { ArchiveIcon, GripIcon, PlusIcon, RefreshIcon, RenameIcon, SearchIcon, TrashIcon } from "./icons.js";
import { apiErrorMessage, btnPrimary, btnSecondary, inputCls, Loading } from "./ui.js";
import { displayValue, FieldInput, parseDraft } from "./FieldInputs.js";

type Props = { client: FlowistryClient; org: string; project: string; canWrite: boolean };
type GroupMeta = FieldSettings["groups"][number];
const muted = "text-xs text-slate-500 dark:text-neutral-400";
const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900";
const DEFAULT_GROUP = "Custom fields";
const fieldGroup = (field: FieldDefinition) => field.group.trim() || DEFAULT_GROUP;
const sameField = (item: FieldDefinition, field: FieldDefinition) => field.id ? item.id === field.id : item.key === field.key;

function orderedGroupNames(settings: FieldSettings, fields: FieldDefinition[]) {
  const names: string[] = [];
  for (const group of settings.groups) {
    if (fields.some(field => fieldGroup(field) === group.name) && !names.includes(group.name)) names.push(group.name);
  }
  for (const field of fields) {
    const name = fieldGroup(field);
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

function normalizeGroups(groups: GroupMeta[], fields: FieldDefinition[]) {
  const names = new Set(fields.map(fieldGroup));
  const next = groups.filter(group => names.has(group.name));
  for (const name of names) if (!next.some(group => group.name === name)) next.push({ name, sidebar: false, collapsed: false });
  return next;
}

function groupedFields(settings: FieldSettings, fields: FieldDefinition[]) {
  const names = orderedGroupNames(settings, fields);
  return names.map(name => ({
    name,
    meta: settings.groups.find(group => group.name === name) ?? { name, sidebar: false, collapsed: false },
    fields: fields.filter(field => fieldGroup(field) === name),
  }));
}

function replaceGroupedFields(settings: FieldSettings, groupNames: string[], fieldsByGroup: Map<string, FieldDefinition[]>,
  archivedFields: FieldDefinition[]) {
  const fields = [...groupNames.flatMap(name => fieldsByGroup.get(name) ?? []), ...archivedFields];
  const groups = groupNames.map(name => settings.groups.find(group => group.name === name) ?? { name, sidebar: false, collapsed: false });
  return { ...settings, fields, groups: normalizeGroups(groups, fields) };
}

function moveField(settings: FieldSettings, draggedKey: string, targetGroup: string,
  anchor?: { key: string; position: "before" | "after" }): FieldSettings {
  const active = settings.fields.filter(field => !field.archived);
  const archived = settings.fields.filter(field => field.archived);
  const dragged = active.find(field => field.key === draggedKey);
  if (!dragged) return settings;
  const groupNames = orderedGroupNames(settings, active);
  const fieldsByGroup = new Map(groupNames.map(name => [name, active.filter(field => fieldGroup(field) === name)]));
  if (!fieldsByGroup.has(targetGroup)) fieldsByGroup.set(targetGroup, []);
  const oldGroup = fieldGroup(dragged);
  fieldsByGroup.set(oldGroup, (fieldsByGroup.get(oldGroup) ?? []).filter(field => field.key !== draggedKey));
  const moved = { ...dragged, group: targetGroup === DEFAULT_GROUP ? "" : targetGroup };
  const targetFields = [...(fieldsByGroup.get(targetGroup) ?? [])];
  let index = targetFields.length;
  if (anchor) {
    const found = targetFields.findIndex(field => field.key === anchor.key);
    if (found >= 0) index = anchor.position === "before" ? found : found + 1;
  }
  targetFields.splice(index, 0, moved);
  fieldsByGroup.set(targetGroup, targetFields);
  const nextNames = groupNames.filter(name => name !== oldGroup || (fieldsByGroup.get(oldGroup)?.length ?? 0) > 0);
  if (!nextNames.includes(targetGroup)) nextNames.push(targetGroup);
  return replaceGroupedFields(settings, nextNames, fieldsByGroup, archived);
}

function reorderGroups(settings: FieldSettings, dragged: string, target: string): FieldSettings {
  const active = settings.fields.filter(field => !field.archived);
  const archived = settings.fields.filter(field => field.archived);
  const names = orderedGroupNames(settings, active);
  const from = names.indexOf(dragged);
  const to = names.indexOf(target);
  if (from < 0 || to < 0 || from === to) return settings;
  const next = [...names];
  const [moved] = next.splice(from, 1);
  const targetIndex = next.indexOf(target);
  next.splice(targetIndex < 0 ? next.length : targetIndex, 0, moved!);
  const fieldsByGroup = new Map(next.map(name => [name, active.filter(field => fieldGroup(field) === name)]));
  return replaceGroupedFields(settings, next, fieldsByGroup, archived);
}

export default function FieldSettingsPanel({ client, org, project, canWrite }: Props) {
  const api = useMemo(() => client.tickets(org, project), [client, org, project]);
  const config = useResource(api.fieldSettings, [api]);
  const usageResource = useResource(api.fieldUsage, [api]);
  const boards = useResource(() => client.boards(org, project).list(), [client, org, project]);
  const [editing, setEditing] = useState<FieldDefinition | null>(null);
  const [deleting, setDeleting] = useState<FieldDefinition | null>(null);
  const [archiving, setArchiving] = useState<FieldDefinition | null>(null);
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "archived">("all");
  const [drag, setDrag] = useState<{ kind: "field"; key: string } | { kind: "group"; name: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<FieldSettings>();
  const usage = usageResource.data;
  const settings = saved ?? config.data;
  if (config.error) return <Alert variant="error">{config.error}</Alert>;
  if (!settings) return <Loading label="Loading ticket fields…" />;

  async function save(next: FieldSettings, migrations?: Partial<FieldSettingsMigrations>) {
    setBusy(true); setError("");
    try {
      const result = await api.saveFieldSettings({
        ...next,
        ...(migrations?.optionRenames && Object.keys(migrations.optionRenames).length > 0 ? { optionRenames: migrations.optionRenames } : {}),
        ...(migrations?.clearOptions && Object.keys(migrations.clearOptions).length > 0 ? { clearOptions: migrations.clearOptions } : {}),
      });
      setSaved(result);
      setEditing(null); setDeleting(null); setArchiving(null); setEditingGroup(null);
      setDrag(null); setOver(null);
      usageResource.reload();
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  const fields = settings.fields;
  const needle = query.trim().toLowerCase();
  const matches = (field: FieldDefinition) => !needle
    || `${field.label} ${field.key} ${field.description} ${field.type} ${fieldGroup(field)}`.toLowerCase().includes(needle);
  const activeFields = fields.filter(field => !field.archived && matches(field));
  const archivedFields = fields.filter(field => field.archived && matches(field));
  const groups = groupedFields(settings, activeFields);
  const usageFor = (field: FieldDefinition) => usage?.tickets[field.key] ?? 0;
  const showActive = filter !== "archived";
  const showArchived = filter !== "active";

  function edit(field: FieldDefinition) { setEditing(field); setError(""); }
  function archiveField(field: FieldDefinition) {
    void save({ ...settings!, fields: fields.map(item => sameField(item, field) ? { ...item, archived: true } : item) });
  }
  function restoreField(field: FieldDefinition) {
    void save({ ...settings!, fields: fields.map(item => sameField(item, field) ? { ...item, archived: false } : item) });
  }
  function remove(field: FieldDefinition) {
    void save({ ...settings!, fields: fields.filter(item => !sameField(item, field)) });
  }

  return <div className="max-w-5xl space-y-4 text-sm">
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-semibold">Ticket fields</h2>
          <p className={muted}>Share structured values across tickets, pipelines and agents.</p></div>
        {canWrite && <button className={btnPrimary} disabled={busy} onClick={() => edit(fieldDefinition.parse({ label: "New field", key: "new_field", type: "text" }))}>
          <PlusIcon className="size-4" />Add field</button>}
      </div>
      {fields.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1">
          <SearchIcon aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400 dark:text-neutral-500" />
          <input aria-label="Search ticket fields" className={`${inputCls} pl-8`} placeholder="Search fields, keys or groups…"
            value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        <div role="tablist" aria-label="Filter ticket fields" className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-neutral-700 dark:bg-neutral-800/60">
          {([["all", "All"], ["active", "Active"], ["archived", "Archived"]] as const).map(([value, label]) => <button key={value} type="button" role="tab"
            aria-selected={filter === value} onClick={() => setFilter(value)}
            className={`cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
              filter === value ? "bg-white text-slate-900 shadow-sm dark:bg-neutral-900 dark:text-neutral-100"
                : "text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-200"}`}>
            {label}{value === "archived" && fields.some(field => field.archived) ? ` (${fields.filter(field => field.archived).length})` : ""}
          </button>)}
        </div>
      </div>}
      {error !== "" && !editing && !deleting && !archiving && !editingGroup && <div className="mt-3"><Alert variant="error">{error}</Alert></div>}
      {!fields.length && <p className="mt-5 rounded-lg border border-dashed border-slate-300 p-5 text-center text-slate-500 dark:border-neutral-700 dark:text-neutral-400">
        No custom fields yet. Add a field such as Implementation plan or QA passed.</p>}
      {fields.length > 0 && showActive && groups.length === 0 && filter !== "all" && <p className={`mt-5 ${muted}`}>No active fields match your search.</p>}
      {fields.length > 0 && filter === "all" && groups.length === 0 && archivedFields.length === 0 && <p className={`mt-5 ${muted}`}>No fields match your search.</p>}
      {fields.length > 0 && filter === "archived" && archivedFields.length === 0 && <p className={`mt-5 ${muted}`}>No archived fields match your search.</p>}

      {showActive && <div className="mt-4 space-y-3">
        {groups.map(({ name, meta, fields: groupFields }) => {
          return <section key={name}
          aria-label={`Group ${name}`}
          onDragOver={e => {
            if (!canWrite || busy) return;
            if (drag?.kind === "group" && drag.name !== name) { e.preventDefault(); setOver(`group:${name}`); }
            else if (drag?.kind === "field") { e.preventDefault(); setOver(`group-body:${name}`); }
          }}
          onDragLeave={over === `group:${name}` || over === `group-body:${name}` ? e => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
          } : undefined}
          onDrop={e => {
            e.preventDefault();
            if (!drag || !canWrite || busy) return;
            if (drag.kind === "group" && drag.name !== name) void save(reorderGroups(settings, drag.name, name));
            else if (drag.kind === "field") void save(moveField(settings, drag.key, name));
            setDrag(null); setOver(null);
          }}
          className={`rounded-xl border p-3 transition-colors ${
            over === `group:${name}` || over === `group-body:${name}`
              ? "border-indigo-400 bg-indigo-50/60 dark:border-indigo-500/70 dark:bg-indigo-500/10"
              : "border-slate-200 dark:border-neutral-800"}`}>
          <div className="flex flex-wrap items-center gap-2">
            {canWrite && <span draggable={!busy} title="Drag to reorder group" aria-label={`Drag group ${name}`}
              onDragStart={e => { e.stopPropagation(); setDrag({ kind: "group", name }); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", name); }}
              onDragEnd={() => { setDrag(null); setOver(null); }}
              className="inline-flex cursor-grab items-center text-slate-400 active:cursor-grabbing dark:text-neutral-500"><GripIcon className="size-4" /></span>}
            <h3 className="font-semibold">{name}</h3>
            <span className={muted}>{groupFields.length} field{groupFields.length === 1 ? "" : "s"}</span>
            {meta.sidebar && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">Sidebar</span>}
            {meta.collapsed && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">Collapsed</span>}
            {canWrite && <div className="ml-auto flex items-center gap-1">
              <button type="button" className={btnSecondary} aria-label={`Edit group ${name}`} onClick={() => { setEditingGroup(name); setError(""); }}>
                <RenameIcon className="size-4" />Group
              </button>
            </div>}
          </div>
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-neutral-800">
            {groupFields.map(field => <li key={field.id ?? field.key}
              onDragOver={e => {
                if (drag?.kind !== "field" || !canWrite || busy) return;
                e.preventDefault(); e.stopPropagation(); setOver(`field:${field.key}`);
              }}
              onDragLeave={over === `field:${field.key}` ? e => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
              } : undefined}
              onDrop={e => {
                if (drag?.kind !== "field" || !canWrite || busy) return;
                e.preventDefault(); e.stopPropagation();
                if (drag.key !== field.key) void save(moveField(settings, drag.key, name, { key: field.key, position: "before" }));
                setDrag(null); setOver(null);
              }}
              className={`flex items-center gap-3 rounded-md py-3 transition-colors ${over === `field:${field.key}` ? "bg-indigo-50/70 ring-1 ring-indigo-300 dark:bg-indigo-500/10 dark:ring-indigo-500/40" : ""}`}>
              {canWrite && <span draggable={!busy} title="Drag to reorder field" aria-label={`Drag field ${field.label}`}
                onDragStart={e => { e.stopPropagation(); setDrag({ kind: "field", key: field.key }); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", field.key); }}
                onDragEnd={() => { setDrag(null); setOver(null); }}
                className="inline-flex cursor-grab items-center px-1 text-slate-400 active:cursor-grabbing dark:text-neutral-500"><GripIcon className="size-4" /></span>}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{field.label} {field.required && "*"} {field.dynamic && <span className="font-normal text-slate-400 dark:text-neutral-500">· Dynamic</span>}</p>
                <p className={`${muted} truncate`} title={field.description || undefined}><code>{field.key}</code> · {field.type}
                  {field.card && " · Card"} {!field.human && " · Read-only for people"} {!field.pipeline && " · Read-only for pipelines"}</p>
              </div>
              {usageFor(field) > 0 && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-neutral-800 dark:text-neutral-300"
                title={`${usageFor(field)} ticket${usageFor(field) === 1 ? "" : "s"} use this field`}>
                {usageFor(field)} ticket{usageFor(field) === 1 ? "" : "s"}</span>}
              {canWrite && <div className="flex shrink-0 items-center gap-1">
                <button type="button" className={btnSecondary} disabled={busy} onClick={() => edit(field)}>Edit</button>
                <button type="button" className="inline-flex h-9 cursor-pointer items-center justify-center rounded-md border border-slate-300 bg-white px-2.5 text-slate-600 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300"
                  aria-label={`Archive ${field.label}`} title="Archive field" disabled={busy}
                  onClick={() => { setError(""); setArchiving(field); }}>
                  <ArchiveIcon className="size-4" aria-hidden="true" />
                </button>
                <button type="button" className="inline-flex h-9 cursor-pointer items-center justify-center rounded-md border border-slate-300 bg-white px-2.5 text-red-700 transition-colors hover:border-red-300 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-500 disabled:cursor-default disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900 dark:text-red-400 dark:hover:border-red-500/40 dark:hover:bg-red-500/10"
                  aria-label={`Delete ${field.label}`} title="Delete field" disabled={busy}
                  onClick={() => { setError(""); setDeleting(field); }}>
                  <TrashIcon className="size-4" aria-hidden="true" />
                </button>
              </div>}
            </li>)}
          </ul>
        </section>;
        })}
      </div>}

      {showArchived && archivedFields.length > 0 && <section aria-label="Archived fields" className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-neutral-800 dark:bg-neutral-950/30">
        <div className="flex items-center gap-2">
          <ArchiveIcon aria-hidden="true" className="size-4 text-slate-400 dark:text-neutral-500" />
          <h3 className="font-semibold">Archived</h3>
          <span className={muted}>{archivedFields.length}</span>
        </div>
        <p className={`mt-1 ${muted}`}>Archived fields stay hidden from tickets and pipelines while keeping their saved values.</p>
        <ul className="mt-2 divide-y divide-slate-100 dark:divide-neutral-800">
          {archivedFields.map(field => <li key={field.id ?? field.key} className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-slate-600 dark:text-neutral-300">{field.label}</p>
              <p className={`${muted} truncate`}><code>{field.key}</code> · {field.type} · {fieldGroup(field)}</p>
            </div>
            {canWrite && <div className="flex shrink-0 items-center gap-1">
              <button type="button" className="inline-flex h-9 cursor-pointer items-center justify-center rounded-md border border-slate-300 bg-white px-2.5 text-slate-600 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300"
                aria-label={`Unarchive ${field.label}`} title="Unarchive field" disabled={busy} onClick={() => restoreField(field)}>
                <RefreshIcon className="size-4" aria-hidden="true" />
              </button>
              <button type="button" className={btnSecondary} disabled={busy} onClick={() => edit(field)}>Edit</button>
              <button type="button" className="inline-flex h-9 cursor-pointer items-center justify-center rounded-md border border-slate-300 bg-white px-2.5 text-red-700 transition-colors hover:border-red-300 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-500 disabled:cursor-default disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900 dark:text-red-400 dark:hover:border-red-500/40 dark:hover:bg-red-500/10"
                aria-label={`Delete ${field.label}`} title="Delete field" disabled={busy}
                onClick={() => { setError(""); setDeleting(field); }}>
                <TrashIcon className="size-4" aria-hidden="true" />
              </button>
            </div>}
          </li>)}
        </ul>
      </section>}
    </section>

    <section className={`${card} space-y-4`}>
      <h2 className="font-semibold">Automation & storage</h2>
      <label className="flex items-center gap-2"><input type="checkbox" checked={settings.dynamic} disabled={busy || !canWrite}
        onChange={e => void save({ ...settings, dynamic: e.target.checked })} />Allow dynamic field creation</label>
      <p className={muted}>When a writer requests creation, Flowistry infers the field type from its first value. Edit a dynamic field to promote it to a typed field.</p>
      <form key={settings.keepVersions} onSubmit={e => {
        e.preventDefault(); void save({ ...settings, keepVersions: Number(new FormData(e.currentTarget).get("versions")) });
      }} className="flex flex-wrap items-end gap-2">
        <label>Versions to keep per artifact key
          <input name="versions" className={`${inputCls} mt-1`} type="number" required min={0} max={1000} disabled={!canWrite || busy} defaultValue={settings.keepVersions} /></label>
        {canWrite && <button className={btnSecondary} disabled={busy}>Save retention</button>}
      </form>
      <p className={muted}>0 keeps all versions. Publishing removes older versions beyond this limit unless a ticket field references them.</p>
    </section>

    {editing && <DefinitionDialog field={editing} settings={settings} usage={usage} boards={boards.data ?? []} api={api} busy={busy} error={error}
      close={() => { setEditing(null); setError(""); }} save={save} />}
    {editingGroup && <GroupDialog name={editingGroup} settings={settings} busy={busy} error={error}
      close={() => { setEditingGroup(null); setError(""); }} save={save} />}
    {archiving && <ArchiveFieldDialog field={archiving} usage={usage?.tickets[archiving.key] ?? 0}
      busy={busy} error={error} close={() => { if (!busy) { setArchiving(null); setError(""); } }}
      archive={() => archiveField(archiving)} />}
    {deleting && <DeleteFieldDialog field={deleting} usage={usage?.tickets[deleting.key] ?? 0}
      busy={busy} error={error} close={() => { if (!busy) { setDeleting(null); setError(""); } }}
      remove={() => remove(deleting)} />}
  </div>;
}

function ArchiveFieldDialog({ field, usage, busy, error, close, archive }: {
  field: FieldDefinition; usage: number;
  busy: boolean; error: string; close: () => void; archive: () => void;
}) {
  return <Modal title={`Archive “${field.label}”?`}
    description="Archived fields stay hidden from tickets and pipelines while keeping their saved values."
    width="max-w-md" onClose={close}
    footer={<>
      <button type="button" className={btnSecondary} disabled={busy} onClick={close}>Keep field</button>
      <button type="button" className={btnPrimary} disabled={busy} onClick={archive}>{busy ? "Archiving…" : "Archive field"}</button>
    </>}>
    <p className="text-sm text-slate-600 dark:text-neutral-300">
      You can restore it later from the Archived section.
      {usage > 0 && ` Its saved values on ${usage} ticket${usage === 1 ? "" : "s"} will be kept.`}
    </p>
    {error && <div className="mt-3"><Alert variant="error">{error}</Alert></div>}
  </Modal>;
}

function DeleteFieldDialog({ field, usage, busy, error, close, remove }: {
  field: FieldDefinition; usage: number;
  busy: boolean; error: string; close: () => void; remove: () => void;
}) {
  return <Modal title={`Delete “${field.label}”?`}
    description={usage > 0
      ? `This removes the field from Ticket fields and clears its saved values from ${usage} ticket${usage === 1 ? "" : "s"}. This cannot be undone.`
      : "This removes the field from Ticket fields. No tickets currently have a saved value for it. This cannot be undone."}
    width="max-w-md" onClose={close}
    footer={<>
      <button type="button" className={btnSecondary} disabled={busy} onClick={close}>Keep field</button>
      <button type="button" className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-red-600 px-3.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-red-500 disabled:cursor-default disabled:opacity-50"
        disabled={busy} onClick={remove}>{busy ? "Deleting…" : usage > 0 ? `Delete and clear ${usage} ticket${usage === 1 ? "" : "s"}` : "Delete field"}</button>
    </>}>
    {usage > 0 && <Alert variant="warning">Deleting will permanently clear these saved values. To keep them, archive the field first.</Alert>}
    {error && <div className="mt-3"><Alert variant="error">{error}</Alert></div>}
  </Modal>;
}

function GroupDialog({ name: oldName, settings, busy, error, close, save }: {
  name: string; settings: FieldSettings; busy: boolean; error: string; close: () => void;
  save: (settings: FieldSettings, migrations?: Partial<FieldSettingsMigrations>) => Promise<void>;
}) {
  const meta = settings.groups.find(group => group.name === oldName) ?? { name: oldName, sidebar: false, collapsed: false };
  const [name, setName] = useState(oldName);
  const [sidebar, setSidebar] = useState(meta.sidebar);
  const [collapsed, setCollapsed] = useState(meta.collapsed);
  const [problem, setProblem] = useState("");
  function submit() {
    setProblem("");
    const trimmed = name.trim();
    if (!trimmed) { setProblem("Group name is required."); return; }
    if (trimmed !== oldName && orderedGroupNames(settings, settings.fields).includes(trimmed)) {
      setProblem("A group with this name already exists."); return;
    }
    const fields = settings.fields.map(field => fieldGroup(field) === oldName
      ? { ...field, group: trimmed === DEFAULT_GROUP ? "" : trimmed } : field);
    const hasMeta = settings.groups.some(group => group.name === oldName);
    const groups = settings.groups.map(group => group.name === oldName ? { ...group, name: trimmed, sidebar, collapsed } : group);
    if (!hasMeta) groups.push({ name: trimmed, sidebar, collapsed });
    const deduped = groups.filter((group, index, all) => all.findIndex(item => item.name === group.name) === index);
    void save({ ...settings, fields, groups: normalizeGroups(deduped, fields) });
  }
  return <Modal title={`Edit group “${oldName}”`} width="max-w-md" onClose={() => { if (!busy) close(); }}
    footer={<><button type="button" className={btnSecondary} disabled={busy} onClick={close}>Cancel</button>
      <button type="button" className={btnPrimary} disabled={busy || !name.trim()} onClick={submit}>{busy ? "Saving…" : "Save group"}</button></>}>
    <div className="space-y-3 text-sm">
      <label className="block">Group name<input autoFocus className={`${inputCls} mt-1`} maxLength={60} value={name}
        onChange={e => { setName(e.target.value); setProblem(""); }} /></label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={sidebar} onChange={e => setSidebar(e.target.checked)} />Group in sidebar</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={collapsed} onChange={e => setCollapsed(e.target.checked)} />Group starts collapsed</label>
      <p className={muted}>Renaming a group updates all fields in it. Field order inside the group is kept.</p>
      {(problem || error) && <Alert variant="error">{problem || error}</Alert>}
    </div>
  </Modal>;
}

type OptionRow = { rowId: string; value: string; original?: string | undefined };

function DefinitionDialog({ field, settings, usage, boards, api, busy, error, close, save }: {
  field: FieldDefinition; settings: FieldSettings; usage: FieldUsage | undefined; boards: { id: string; name: string }[];
  api: ReturnType<FlowistryClient["tickets"]>;
  busy: boolean; error: string; close: () => void;
  save: (settings: FieldSettings, migrations?: Partial<FieldSettingsMigrations>) => Promise<void>;
}) {
  const existing = field.id !== undefined ? settings.fields.some(item => item.id === field.id) : settings.fields.includes(field);
  const original = existing ? settings.fields.find(item => sameField(item, field)) ?? field : undefined;
  const [f, set] = useState<FieldDefinition>(existing ? { ...field } : { ...field, key: "", label: "" });
  const [keyEdited, setKeyEdited] = useState(existing);
  const [optionRows, setOptionRows] = useState<OptionRow[]>(() =>
    f.options.map((value, index) => ({ rowId: `option-${index}-${value}`, value, original: existing ? value : undefined })));
  const [initial, setInitial] = useState(displayValue(f.defaultValue, f.type === "json"));
  const [problem, setProblem] = useState("");
  const [groups, setGroups] = useState(settings.groups);
  const [clearRemoved, setClearRemoved] = useState(false);
  const [optionDrag, setOptionDrag] = useState<string | null>(null);
  const groupName = f.group.trim() || DEFAULT_GROUP;
  const group = groups.find(item => item.name === groupName) ?? { name: groupName, sidebar: false, collapsed: false };
  const types = useResource(() => f.boardId ? api.types(f.boardId) : Promise.resolve([]), [api, f.boardId]);
  const isChoice = f.type === "enum" || f.type === "multi";
  const typeEditable = !existing || field.dynamic === true;
  const existingOptions = original ? (usage?.options[original.key] ?? {}) : {};
  const removedOptions = original
    ? original.options.filter(option => !optionRows.some(row => row.original === option))
    : [];
  const removedUsed = removedOptions.filter(option => (existingOptions[option] ?? 0) > 0);
  const renamedUsed = optionRows.filter(row => row.original && row.original !== row.value.trim())
    .map(row => ({ from: row.original!, to: row.value.trim(), count: existingOptions[row.original!] ?? 0 }));

  function addOption() {
    setOptionRows(rows => [...rows, { rowId: `option-${Date.now()}-${Math.random().toString(36).slice(2)}`, value: "" }]);
  }
  function updateGroup(patch: Partial<GroupMeta>) {
    const next = { ...group, ...patch, name: groupName };
    setGroups(current => current.some(item => item.name === groupName)
      ? current.map(item => item.name === groupName ? next : item) : [...current, next]);
  }
  function submit() {
    setProblem("");
    try {
      const options = isChoice ? optionRows.map(row => row.value.trim()) : [];
      if (isChoice) {
        if (!options.length) throw new Error("Add at least one choice.");
        if (options.some(value => value === "")) throw new Error("Choice values cannot be empty.");
        if (new Set(options).size !== options.length) throw new Error("Choices must be unique.");
      }
      if (isChoice && removedUsed.length > 0 && !clearRemoved)
        throw new Error("Rename removed choices to migrate values or confirm clearing saved values.");
      if (renamedUsed.some(item => item.to === "")) throw new Error("A renamed choice cannot be empty.");
      const promoted = existing && original !== undefined && original.type !== f.type;
      const next = { ...f, group: f.group.trim(), options, ...(promoted ? { dynamic: false } : {}), defaultValue: undefined };
      const defaultValue = initial ? parseDraft([{ ...next, id: next.id } as FieldDefinition], { [f.key]: initial })[f.key] : undefined;
      if (!existing && settings.fields.some(item => item.key === f.key)) throw new Error("This field key is already taken.");
      const def = fieldDefinition.safeParse({ ...next, defaultValue });
      if (!def.success) throw new Error(def.error.issues[0]?.message);
      const nextGroups = groups.some(item => item.name === groupName)
        ? groups.map(item => item.name === groupName ? { ...item, name: groupName } : item)
        : [...groups, group];
      const nextFields = existing
        ? settings.fields.map(item => sameField(item, field) ? def.data : item)
        : [...settings.fields, def.data];
      const optionRenames: Record<string, Record<string, string>> = {};
      if (isChoice && existing) {
        for (const row of optionRows) {
          if (row.original && row.original !== row.value.trim()) (optionRenames[f.key] ??= {})[row.original] = row.value.trim();
        }
      }
      const clearOptions: Record<string, string[]> = {};
      if (isChoice && existing && removedUsed.length > 0 && clearRemoved) clearOptions[f.key] = removedOptions;
      void save({ ...settings, groups: normalizeGroups(nextGroups, nextFields), fields: nextFields },
        { ...(Object.keys(optionRenames).length > 0 ? { optionRenames } : {}), ...(Object.keys(clearOptions).length > 0 ? { clearOptions } : {}) });
    } catch (err) { setProblem(err instanceof Error ? err.message : "Invalid field settings."); }
  }
  return <Modal title={existing ? "Edit ticket field" : "Add ticket field"} width="max-w-2xl" onClose={() => { if (!busy) close(); }}
    footer={<><button type="button" className={btnSecondary} disabled={busy} onClick={close}>Cancel</button>
      <button type="button" className={btnPrimary} disabled={busy || !f.label.trim() || !f.key} onClick={submit}>{busy ? "Saving…" : "Save field"}</button></>}>
    <div className="space-y-3 text-sm">
      <label className="block">Display name<input autoFocus className={`${inputCls} mt-1`} value={f.label} maxLength={80}
        onChange={e => set({ ...f, label: e.target.value, ...(!keyEdited && { key: e.target.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 64) }) })} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Field key<input disabled={existing} className={`${inputCls} mt-1 font-mono`} value={f.key} onChange={e => { setKeyEdited(true); set({ ...f, key: e.target.value }); }} /></label>
        <label>Type<select disabled={!typeEditable} className={`${inputCls} mt-1`} value={f.type} onChange={e => {
          const type = e.target.value as FieldDefinition["type"];
          set({ ...f, type, ...(existing && field.dynamic ? { dynamic: false } : {}) }); setInitial("");
        }}>{fieldTypes.map(type => <option key={type} value={type}>{type}</option>)}</select></label>
      </div>
      <p className={muted}>{existing
        ? typeEditable
          ? "Changing the type promotes this dynamic field to a regular field. Existing values must fit the new type."
          : "Key and type are permanent. Archive this field and add a new field to change them."
        : <>Pipelines read this value as <code>fields.{f.key || "key"}</code>.</>}</p>
      {isChoice && <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium">Choices</span>
          <button type="button" className={btnSecondary} onClick={addOption}><PlusIcon className="size-4" />Add choice</button>
        </div>
        {optionRows.length === 0 && <p className={muted}>No choices yet. Add at least one choice.</p>}
        <div className="space-y-1.5">
          {optionRows.map((row, index) => {
            const count = row.original ? (existingOptions[row.original] ?? 0) : 0;
            const renamed = row.original !== undefined && row.original !== row.value.trim();
            return <div key={row.rowId} className="flex flex-wrap items-center gap-1.5"
              onDragOver={e => { if (optionDrag && optionDrag !== row.rowId) e.preventDefault(); }}
              onDrop={e => {
                e.preventDefault();
                if (!optionDrag || optionDrag === row.rowId) return;
                setOptionRows(rows => {
                  const next = [...rows];
                  const from = next.findIndex(item => item.rowId === optionDrag);
                  if (from < 0) return rows;
                  const [moved] = next.splice(from, 1);
                  const to = next.findIndex(item => item.rowId === row.rowId);
                  next.splice(to < 0 ? next.length : to, 0, moved!);
                  return next;
                });
                setOptionDrag(null);
              }}>
              <span draggable={!busy} title="Drag to reorder choice" aria-label={`Drag choice ${index + 1}`}
                onDragStart={e => { e.stopPropagation(); setOptionDrag(row.rowId); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", row.rowId); }}
                onDragEnd={() => setOptionDrag(null)}
                className="inline-flex cursor-grab items-center px-1 text-slate-400 active:cursor-grabbing dark:text-neutral-500"><GripIcon className="size-4" /></span>
              <input className={`${inputCls} min-w-40 flex-1 font-mono`} maxLength={100} aria-label={`Choice ${index + 1}`} placeholder="Choice value"
                value={row.value} onChange={e => {
                  const value = e.target.value;
                  setOptionRows(rows => rows.map(item => item.rowId === row.rowId ? { ...item, value } : item));
                  setClearRemoved(false);
                }} />
              {row.original && <span className={`shrink-0 ${muted}`}>
                {renamed ? (count > 0 ? `renamed · migrates ${count} ticket${count === 1 ? "" : "s"}` : "renamed") : count > 0 ? `${count} ticket${count === 1 ? "" : "s"}` : ""}
              </span>}
              <button type="button" className="inline-flex h-9 cursor-pointer items-center justify-center rounded-md border border-slate-300 bg-white px-2.5 text-red-700 transition-colors hover:border-red-300 hover:bg-red-50 disabled:cursor-default disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900 dark:text-red-400"
                aria-label={`Remove choice ${index + 1}`} title="Remove choice" disabled={busy}
                onClick={() => { setOptionRows(rows => rows.filter(item => item.rowId !== row.rowId)); setClearRemoved(false); }}>
                <TrashIcon className="size-4" />
              </button>
            </div>;
          })}
        </div>
        {removedUsed.length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <p>Removed choices are still used by tickets: {removedUsed.map(option => `“${option}” (${existingOptions[option] ?? 0})`).join(", ")}.</p>
          <label className="mt-2 flex items-center gap-2">
            <input type="checkbox" checked={clearRemoved} onChange={e => setClearRemoved(e.target.checked)} />
            Clear saved values for removed choices
          </label>
        </div>}
      </div>}
      <label className="block">Description<input className={`${inputCls} mt-1`} value={f.description} maxLength={500} onChange={e => set({ ...f, description: e.target.value })} /></label>
      {!["artifact", "artifacts"].includes(f.type) && <FieldInput label="Default for new tickets" field={{ ...f, options: isChoice ? optionRows.map(row => row.value.trim()).filter(Boolean) : [] }} value={initial} change={setInitial} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Board<select className={`${inputCls} mt-1`} value={f.boardId ?? ""} onChange={e => set({ ...f, boardId: e.target.value || undefined, typeId: undefined })}>
          <option value="">All boards</option>{boards.map(board => <option key={board.id} value={board.id}>{board.name}</option>)}</select></label>
        <label>Ticket type<select className={`${inputCls} mt-1`} disabled={!f.boardId} value={f.typeId ?? ""} onChange={e => set({ ...f, typeId: e.target.value || undefined })}>
          <option value="">All types</option>{types.data?.map(type => <option key={type.id} value={type.id}>{type.name}</option>)}</select></label>
      </div>
      <label className="block">Group<input list="ticket-field-groups" placeholder={DEFAULT_GROUP} className={`${inputCls} mt-1`} value={f.group} onChange={e => set({ ...f, group: e.target.value })} /></label>
      <datalist id="ticket-field-groups">{[...new Set([...settings.groups.map(item => item.name), ...settings.fields.map(item => fieldGroup(item))])].map(name => <option key={name} value={name} />)}</datalist>
      <div className="grid gap-3 sm:grid-cols-2">
        {(["sidebar", "collapsed"] as const).map(key => <label key={key} className="flex items-center gap-2">
          <input type="checkbox" checked={group[key]} onChange={e => updateGroup({ [key]: e.target.checked })} />
          {key === "sidebar" ? "Group in sidebar" : "Group starts collapsed"}</label>)}
        {([["required", "Required"], ["card", "Show on cards"], ["human", "People can edit"], ["pipeline", "Pipelines can edit"],
          ["dynamic", "Dynamic field"]] as const).map(([key, text]) =>
          (key === "dynamic" ? field.dynamic : true) && <label key={key} className="flex items-center gap-2">
            <input type="checkbox" checked={f[key]} onChange={e => set({ ...f, [key]: e.target.checked })} />{text}</label>)}
      </div>
      {(problem || error) && <Alert variant="error">{problem || error}</Alert>}
    </div>
  </Modal>;
}
