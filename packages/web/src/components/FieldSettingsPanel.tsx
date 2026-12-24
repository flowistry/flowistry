import { useMemo, useState } from "react";
import { DEFAULT_FIELD_GROUP, fieldDefinition, fieldTypes, type FieldDefinition, type FieldGroupDefinition,
  type FieldSettings, type FieldSettingsMigrations, type FieldUsage, type FlowistryClient,
  type TicketStatusColor, type TicketStatusIcon } from "@flowistry/core";
import { paths } from "../router.js";
import { useResource } from "../useResource.js";
import Alert from "./Alert.js";
import Link from "./Link.js";
import Modal from "./Modal.js";
import { ArchiveIcon, GripIcon, PlusIcon, RefreshIcon, RenameIcon, SearchIcon, TrashIcon } from "./icons.js";
import { StatusIcon, StatusStylePicker } from "./StatusIcon.js";
import { apiErrorMessage, btnPrimary, btnSecondary, inputCls, Loading, textareaCls } from "./ui.js";
import { displayValue, FieldInput, parseDraft } from "./FieldInputs.js";

type Props = {
  client: FlowistryClient; org: string; project: string; canWrite: boolean;
  productSlug?: string; projectSlug?: string;
};
type GroupMeta = FieldGroupDefinition;
const muted = "text-xs text-slate-500 dark:text-neutral-400";
const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900";
const DEFAULT_GROUP = DEFAULT_FIELD_GROUP;
const iconButton = "inline-flex h-9 cursor-pointer items-center justify-center rounded-md border border-slate-300 bg-white px-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 disabled:cursor-default disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900";
const indigoIconButton = `${iconButton} text-indigo-700 hover:border-indigo-300 hover:bg-indigo-50 focus-visible:outline-indigo-500 dark:text-indigo-300 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/10`;
const neutralIconButton = `${iconButton} text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 focus-visible:outline-indigo-500 dark:text-neutral-300 dark:hover:border-indigo-500/40 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300`;
const dangerIconButton = `${iconButton} text-red-700 hover:border-red-300 hover:bg-red-50 focus-visible:outline-red-500 dark:text-red-400 dark:hover:border-red-500/40 dark:hover:bg-red-500/10`;
const fieldGroup = (field: FieldDefinition) => field.group.trim() || DEFAULT_GROUP;
const sameField = (item: FieldDefinition, field: FieldDefinition) => field.id ? item.id === field.id : item.key === field.key;
const sameGroup = (item: GroupMeta, group: GroupMeta) => group.id ? item.id === group.id : item.name === group.name;
const defaultGroupMeta = (name: string): GroupMeta => ({
  name, description: "", icon: "clipboard-check", color: "slate", sidebar: false, collapsed: false,
});

function normalizeGroups(groups: GroupMeta[], fields: FieldDefinition[]) {
  const next: GroupMeta[] = [];
  for (const group of groups) {
    const name = group.name.trim();
    if (!name || next.some(item => item.name.toLowerCase() === name.toLowerCase())) continue;
    next.push({ ...group, name });
  }
  for (const field of fields) {
    const name = fieldGroup(field);
    if (!next.some(group => group.name === name)) next.push(defaultGroupMeta(name));
  }
  if (next.length === 0) next.push(defaultGroupMeta(DEFAULT_GROUP));
  return next;
}

function moveField(settings: FieldSettings, draggedKey: string, targetGroup: string,
  anchor?: { key: string; position: "before" | "after" }): FieldSettings {
  const active = settings.fields.filter(field => !field.archived);
  const archived = settings.fields.filter(field => field.archived);
  const dragged = active.find(field => field.key === draggedKey);
  if (!dragged) return settings;
  const groupNames = normalizeGroups(settings.groups, active).map(group => group.name);
  if (!groupNames.includes(targetGroup)) groupNames.push(targetGroup);
  const fieldsByGroup = new Map(groupNames.map(name =>
    [name, active.filter(field => fieldGroup(field) === name && field.key !== draggedKey)]));
  const moved = { ...dragged, group: targetGroup };
  const targetFields = [...(fieldsByGroup.get(targetGroup) ?? [])];
  let index = targetFields.length;
  if (anchor) {
    const found = targetFields.findIndex(field => field.key === anchor.key);
    if (found >= 0) index = anchor.position === "before" ? found : found + 1;
  }
  targetFields.splice(index, 0, moved);
  fieldsByGroup.set(targetGroup, targetFields);
  const nextFields = [...groupNames.flatMap(name => fieldsByGroup.get(name) ?? []), ...archived];
  return { ...settings, fields: nextFields, groups: normalizeGroups(settings.groups, nextFields) };
}

function reorderGroups(settings: FieldSettings, dragged: string, target: string): FieldSettings {
  const groups = normalizeGroups(settings.groups, settings.fields);
  const names = groups.map(group => group.name);
  const from = names.indexOf(dragged);
  const to = names.indexOf(target);
  if (from < 0 || to < 0 || from === to) return settings;
  const next = [...names];
  const [moved] = next.splice(from, 1);
  const targetIndex = next.indexOf(target);
  next.splice(targetIndex < 0 ? next.length : targetIndex, 0, moved!);
  const active = settings.fields.filter(field => !field.archived);
  const archived = settings.fields.filter(field => field.archived);
  const nextGroups = next.map(name => groups.find(group => group.name === name)!);
  const nextFields = [
    ...next.flatMap(name => active.filter(field => fieldGroup(field) === name)),
    ...active.filter(field => !next.includes(fieldGroup(field))),
    ...archived,
  ];
  return { ...settings, groups: nextGroups, fields: nextFields };
}

export default function FieldSettingsPanel({ client, org, project, canWrite, productSlug, projectSlug }: Props) {
  const api = useMemo(() => client.tickets(org, project), [client, org, project]);
  const config = useResource(api.fieldSettings, [api]);
  const usageResource = useResource(api.fieldUsage, [api]);
  const boards = useResource(() => client.boards(org, project).list(), [client, org, project]);
  const [editing, setEditing] = useState<FieldDefinition | null>(null);
  const [deleting, setDeleting] = useState<FieldDefinition | null>(null);
  const [archiving, setArchiving] = useState<FieldDefinition | null>(null);
  const [groupDialog, setGroupDialog] = useState<GroupMeta | "new" | null>(null);
  const [deletingGroup, setDeletingGroup] = useState<GroupMeta | null>(null);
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
      setEditing(null); setDeleting(null); setArchiving(null); setGroupDialog(null); setDeletingGroup(null);
      setDrag(null); setOver(null);
      usageResource.reload();
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  const fields = settings.fields;
  const groupList = normalizeGroups(settings.groups, fields);
  const needle = query.trim().toLowerCase();
  const groupMatches = (group: GroupMeta) => !needle || `${group.name} ${group.description}`.toLowerCase().includes(needle);
  const fieldMatches = (field: FieldDefinition) => !needle
    || `${field.label} ${field.key} ${field.description} ${field.type} ${fieldGroup(field)}`.toLowerCase().includes(needle);
  const activeFields = fields.filter(field => !field.archived);
  const archivedFields = fields.filter(field => field.archived && fieldMatches(field));
  const groups = groupList.map(group => {
    const groupFields = activeFields.filter(field => fieldGroup(field) === group.name);
    const groupHit = groupMatches(group);
    const visibleFields = !needle || groupHit ? groupFields : groupFields.filter(fieldMatches);
    return { group, fields: visibleFields, activeCount: groupFields.length, show: !needle || groupHit || visibleFields.length > 0 };
  }).filter(entry => entry.show);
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
  function newTicketHref(group: GroupMeta) {
    if (!productSlug || !projectSlug) return undefined;
    const board = boards.data?.[0];
    if (!board) return undefined;
    return `${paths.board(org, productSlug, projectSlug, board.id)}?newTicket=1&group=${encodeURIComponent(group.name)}`;
  }

  return <div className="max-w-5xl space-y-4 text-sm">
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-semibold">Ticket fields</h2>
          <p className={muted}>Share structured values across tickets, pipelines and agents.</p></div>
        {canWrite && <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnSecondary} disabled={busy} onClick={() => { setGroupDialog("new"); setError(""); }}>
            <PlusIcon className="size-4" />Add group
          </button>
          <button type="button" className={btnPrimary} disabled={busy || groupList.length === 0}
            title={groupList.length === 0 ? "Add a group first" : undefined}
            onClick={() => edit(fieldDefinition.parse({ label: "New field", key: "new_field", type: "text", group: groupList[0]?.name ?? DEFAULT_GROUP }))}>
            <PlusIcon className="size-4" />Add field
          </button>
        </div>}
      </div>
      {(fields.length > 0 || groupList.length > 0) && <div className="mt-4 flex flex-wrap items-center gap-2">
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
      {error !== "" && !editing && !deleting && !archiving && !groupDialog && !deletingGroup && <div className="mt-3"><Alert variant="error">{error}</Alert></div>}
      {!fields.length && <p className="mt-5 rounded-lg border border-dashed border-slate-300 p-5 text-center text-slate-500 dark:border-neutral-700 dark:text-neutral-400">
        No custom fields yet. Add a group, then add a field such as Implementation plan or QA passed.</p>}
      {showActive && groups.length === 0 && needle !== "" && (filter !== "all" || archivedFields.length === 0) &&
        <p className={`mt-5 ${muted}`}>No fields or groups match your search.</p>}
      {filter === "archived" && archivedFields.length === 0 && <p className={`mt-5 ${muted}`}>No archived fields match your search.</p>}

      {showActive && <div className="mt-4 space-y-3">
        {groups.map(({ group, fields: groupFields, activeCount }) => {
          const name = group.name;
          const href = newTicketHref(group);
          return <section key={group.id ?? name}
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
          <div className="flex flex-wrap items-start gap-2">
            {canWrite && <span draggable={!busy} title="Drag to reorder group" aria-label={`Drag group ${name}`}
              onDragStart={e => { e.stopPropagation(); setDrag({ kind: "group", name }); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", name); }}
              onDragEnd={() => { setDrag(null); setOver(null); }}
              className="inline-flex cursor-grab items-center py-0.5 text-slate-400 active:cursor-grabbing dark:text-neutral-500"><GripIcon className="size-4" /></span>}
            <StatusIcon name={group.icon} color={group.color} className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">{name}</h3>
                <span className={muted}>{activeCount} field{activeCount === 1 ? "" : "s"}</span>
                {group.sidebar && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">Sidebar</span>}
                {group.collapsed && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">Collapsed</span>}
              </div>
              {group.description.trim() !== "" && <p className={`${muted} mt-0.5 whitespace-pre-line break-words`}>{group.description}</p>}
            </div>
            {canWrite && <div className="ml-auto flex shrink-0 items-center gap-1">
              {href !== undefined && <Link to={href} className={indigoIconButton} aria-label={`New ticket in ${name}`} title="New ticket in this group">
                <PlusIcon className="size-4" aria-hidden="true" />
              </Link>}
              <button type="button" className={neutralIconButton} aria-label={`Edit group ${name}`} title="Edit group" disabled={busy}
                onClick={() => { setGroupDialog(group); setError(""); }}>
                <RenameIcon className="size-4" aria-hidden="true" />
              </button>
              <button type="button" className={dangerIconButton} aria-label={`Delete group ${name}`} title="Delete group" disabled={busy}
                onClick={() => { setDeletingGroup(group); setError(""); }}>
                <TrashIcon className="size-4" aria-hidden="true" />
              </button>
            </div>}
          </div>
          {groupFields.length === 0
            ? <p className={`${muted} mt-3`}>No fields in this group yet.</p>
            : <ul className="mt-2 divide-y divide-slate-100 dark:divide-neutral-800">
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
                <button type="button" className={neutralIconButton} aria-label={`Archive ${field.label}`} title="Archive field" disabled={busy}
                  onClick={() => { setError(""); setArchiving(field); }}>
                  <ArchiveIcon className="size-4" aria-hidden="true" />
                </button>
                <button type="button" className={dangerIconButton} aria-label={`Delete ${field.label}`} title="Delete field" disabled={busy}
                  onClick={() => { setError(""); setDeleting(field); }}>
                  <TrashIcon className="size-4" aria-hidden="true" />
                </button>
              </div>}
            </li>)}
          </ul>}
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
              <button type="button" className={neutralIconButton} aria-label={`Unarchive ${field.label}`} title="Unarchive field" disabled={busy} onClick={() => restoreField(field)}>
                <RefreshIcon className="size-4" aria-hidden="true" />
              </button>
              <button type="button" className={btnSecondary} disabled={busy} onClick={() => edit(field)}>Edit</button>
              <button type="button" className={dangerIconButton} aria-label={`Delete ${field.label}`} title="Delete field" disabled={busy}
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
    {groupDialog !== null && <GroupDialog group={groupDialog === "new" ? undefined : groupDialog} settings={settings}
      busy={busy} error={error} close={() => { if (!busy) { setGroupDialog(null); setError(""); } }} save={save} />}
    {deletingGroup && <DeleteGroupDialog group={deletingGroup}
      fieldCount={fields.filter(field => fieldGroup(field) === deletingGroup.name).length}
      onlyGroup={groupList.length <= 1}
      busy={busy} error={error} close={() => { if (!busy) { setDeletingGroup(null); setError(""); } }}
      remove={() => { void save({ ...settings, groups: settings.groups.filter(group => !sameGroup(group, deletingGroup)) }); }} />}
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

function DeleteGroupDialog({ group, fieldCount, onlyGroup, busy, error, close, remove }: {
  group: GroupMeta; fieldCount: number; onlyGroup: boolean; busy: boolean; error: string; close: () => void; remove: () => void;
}) {
  const blocked = fieldCount > 0 || onlyGroup;
  return <Modal title={`Delete group “${group.name}”?`} width="max-w-md" onClose={close}
    description={fieldCount > 0 ? "This group still contains fields."
      : onlyGroup ? "Keep at least one group."
        : "The group is removed from Ticket fields. Fields and their values are not affected."}
    footer={<>
      <button type="button" className={btnSecondary} disabled={busy} onClick={close}>Keep group</button>
      {!blocked && <button type="button" className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-red-600 px-3.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-red-500 disabled:cursor-default disabled:opacity-50"
        disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete group"}</button>}
    </>}>
    {fieldCount > 0 && <Alert variant="warning">Move or delete the {fieldCount} field{fieldCount === 1 ? "" : "s"} in this group first.</Alert>}
    {onlyGroup && fieldCount === 0 && <Alert variant="warning">Ticket fields need at least one group. Create another group before deleting this one.</Alert>}
    {error && <div className="mt-3"><Alert variant="error">{error}</Alert></div>}
  </Modal>;
}

function GroupDialog({ group, settings, busy, error, close, save }: {
  group: GroupMeta | undefined; settings: FieldSettings; busy: boolean; error: string; close: () => void;
  save: (settings: FieldSettings, migrations?: Partial<FieldSettingsMigrations>) => Promise<void>;
}) {
  const existing = group !== undefined;
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [icon, setIcon] = useState<TicketStatusIcon>(group?.icon ?? "clipboard-check");
  const [color, setColor] = useState<TicketStatusColor>(group?.color ?? "slate");
  const [sidebar, setSidebar] = useState(group?.sidebar ?? false);
  const [collapsed, setCollapsed] = useState(group?.collapsed ?? false);
  const [problem, setProblem] = useState("");
  function submit() {
    setProblem("");
    const trimmed = name.trim();
    if (!trimmed) { setProblem("Group name is required."); return; }
    if (settings.groups.some(item => (!group || !sameGroup(item, group)) && item.name.toLowerCase() === trimmed.toLowerCase())) {
      setProblem("A group with this name already exists."); return;
    }
    const oldName = group?.name ?? "";
    const fields = existing
      ? settings.fields.map(field => fieldGroup(field) === oldName ? { ...field, group: trimmed } : field)
      : settings.fields;
    const groups = existing
      ? settings.groups.map(item => sameGroup(item, group) ? { ...item, name: trimmed, description: description.trim(), icon, color, sidebar, collapsed } : item)
      : [...settings.groups, { name: trimmed, description: description.trim(), icon, color, sidebar, collapsed }];
    void save({ ...settings, fields, groups: normalizeGroups(groups, fields) });
  }
  return <Modal title={existing ? `Edit group “${group.name}”` : "Add group"} width="max-w-lg" onClose={() => { if (!busy) close(); }}
    footer={<><button type="button" className={btnSecondary} disabled={busy} onClick={close}>Cancel</button>
      <button type="button" className={btnPrimary} disabled={busy || !name.trim()} onClick={submit}>{busy ? "Saving…" : existing ? "Save group" : "Create group"}</button></>}>
    <div className="space-y-3 text-sm">
      <div>
        <p className={`${muted} mb-1.5 font-medium uppercase tracking-wide`}>Preview</p>
        <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-neutral-800 dark:bg-neutral-950/40">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white dark:border-neutral-700 dark:bg-neutral-900">
            <StatusIcon name={icon} color={color} className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{name.trim() || "Group name"}</p>
            <p className={`${muted} mt-0.5 whitespace-pre-line break-words`}>
              {description.trim() || "Group description"}
            </p>
          </div>
        </div>
      </div>
      <label className="block">Group name<input autoFocus className={`${inputCls} mt-1`} maxLength={60} value={name}
        onChange={e => { setName(e.target.value); setProblem(""); }} /></label>
      <label className="block">Description<textarea rows={3} className={`${textareaCls} mt-1`} maxLength={500} placeholder="What belongs in this group?"
        value={description} onChange={e => setDescription(e.target.value)} /></label>
      <span className="block">Icon & color
        <span className="mt-1 inline-flex items-center rounded-lg border border-slate-300 bg-white p-0.5 shadow-xs dark:border-neutral-700 dark:bg-neutral-950/50">
          <StatusStylePicker name={icon} color={color} disabled={busy} label="Choose group icon and color"
            onChange={({ icon: nextIcon, color: nextColor }) => {
              if (nextIcon !== undefined) setIcon(nextIcon);
              if (nextColor !== undefined) setColor(nextColor);
            }} />
        </span></span>
      <div className="space-y-2">
        <label className="flex items-start gap-2.5">
          <input type="checkbox" className="mt-0.5" checked={sidebar} onChange={e => setSidebar(e.target.checked)} />
          <span><span className="block font-medium">Group in sidebar</span>
            <span className={`${muted} block`}>Show this group in the ticket sidebar.</span></span>
        </label>
        <label className="flex items-start gap-2.5">
          <input type="checkbox" className="mt-0.5" checked={collapsed} onChange={e => setCollapsed(e.target.checked)} />
          <span><span className="block font-medium">Group starts collapsed</span>
            <span className={`${muted} block`}>Collapse this group by default on tickets.</span></span>
        </label>
      </div>
      <p className={muted}>{existing
        ? "Renaming a group updates all fields in it and keeps their order."
        : "After creating the group, add fields to it or move existing ones."}</p>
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
  const groupNames = settings.groups.length > 0 ? settings.groups.map(item => item.name) : [DEFAULT_GROUP];
  const initialGroup = groupNames.includes(fieldGroup(field)) ? fieldGroup(field) : groupNames[0]!;
  const [f, set] = useState<FieldDefinition>(existing
    ? { ...field, group: initialGroup }
    : { ...field, key: "", label: "", group: initialGroup });
  const [keyEdited, setKeyEdited] = useState(existing);
  const [optionRows, setOptionRows] = useState<OptionRow[]>(() =>
    f.options.map((value, index) => ({ rowId: `option-${index}-${value}`, value, original: existing ? value : undefined })));
  const [initial, setInitial] = useState(displayValue(f.defaultValue, f.type === "json"));
  const [problem, setProblem] = useState("");
  const [clearRemoved, setClearRemoved] = useState(false);
  const [optionDrag, setOptionDrag] = useState<string | null>(null);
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
      const group = groupNames.includes(f.group) ? f.group : groupNames[0]!;
      const next = { ...f, group, options, ...(promoted ? { dynamic: false } : {}), defaultValue: undefined };
      const defaultValue = initial ? parseDraft([{ ...next, id: next.id } as FieldDefinition], { [f.key]: initial })[f.key] : undefined;
      if (!existing && settings.fields.some(item => item.key === f.key)) throw new Error("This field key is already taken.");
      const def = fieldDefinition.safeParse({ ...next, defaultValue });
      if (!def.success) throw new Error(def.error.issues[0]?.message);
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
      void save({ ...settings, fields: nextFields },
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
      <div className="grid gap-3 sm:grid-cols-3">
        <label>Group<select className={`${inputCls} mt-1`} value={f.group} onChange={e => set({ ...f, group: e.target.value })}>
          {groupNames.map(name => <option key={name} value={name}>{name}</option>)}</select></label>
        <label>Board<select className={`${inputCls} mt-1`} value={f.boardId ?? ""} onChange={e => set({ ...f, boardId: e.target.value || undefined, typeId: undefined })}>
          <option value="">All boards</option>{boards.map(board => <option key={board.id} value={board.id}>{board.name}</option>)}</select></label>
        <label>Ticket type<select className={`${inputCls} mt-1`} disabled={!f.boardId} value={f.typeId ?? ""} onChange={e => set({ ...f, typeId: e.target.value || undefined })}>
          <option value="">All types</option>{types.data?.map(type => <option key={type.id} value={type.id}>{type.name}</option>)}</select></label>
      </div>
      <p className={muted}>Choose one of the existing groups. Create and edit groups from the Ticket fields page.</p>
      <div className="space-y-2">
        {([
          ["required", "Required", "Must be filled when a ticket is created."],
          ["card", "Show on cards", "Show the value on board cards."],
          ["human", "People can edit", "Allow editing from the ticket page."],
          ["pipeline", "Pipelines can edit", "Allow pipelines and agents to write it."],
          ["dynamic", "Dynamic field", "Infer the type from the first value."],
        ] as const).map(([key, text, hint]) =>
          (key === "dynamic" ? field.dynamic : true) && <label key={key} className="flex items-start gap-2.5">
            <input type="checkbox" className="mt-0.5" checked={f[key]} onChange={e => set({ ...f, [key]: e.target.checked })} />
            <span><span className="block font-medium">{text}</span>
              <span className={`${muted} block`}>{hint}</span></span>
          </label>)}
      </div>
      {(problem || error) && <Alert variant="error">{problem || error}</Alert>}
    </div>
  </Modal>;
}
