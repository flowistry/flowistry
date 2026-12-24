import { useMemo, useState } from "react";
import { fieldDefinition, fieldTypes, type FieldDefinition, type FieldSettings, type FlowistryClient } from "@flowistry/core";
import { useResource } from "../useResource.js";
import Alert from "./Alert.js";
import Modal from "./Modal.js";
import { ChevronDownIcon, ChevronUpIcon, PlusIcon, TrashIcon } from "./icons.js";
import { apiErrorMessage, btnPrimary, btnSecondary, inputCls, Loading } from "./ui.js";
import { displayValue, FieldInput, parseDraft } from "./FieldInputs.js";

type Props = { client: FlowistryClient; org: string; project: string; canWrite: boolean };
const muted = "text-xs text-slate-500 dark:text-neutral-400";
const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900";
export default function FieldSettingsPanel({ client, org, project, canWrite }: Props) {
  const api = useMemo(() => client.tickets(org, project), [client, org, project]);
  const config = useResource(api.fieldSettings, [api]);
  const boards = useResource(() => client.boards(org, project).list(), [client, org, project]);
  const [editing, setEditing] = useState<FieldDefinition | null>(null);
  const [deleting, setDeleting] = useState<FieldDefinition | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<FieldSettings>();
  const settings = saved ?? config.data;
  if (config.error) return <Alert variant="error">{config.error}</Alert>;
  if (!settings) return <Loading label="Loading ticket fields…" />;
  async function save(next: FieldSettings) {
    setBusy(true); setError("");
    try { setSaved(await api.saveFieldSettings(next)); setEditing(null); setDeleting(null); }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }
  const { fields } = settings;
  function move(i: number, delta: number) {
    const ordered = [...fields];
    ordered.splice(i + delta, 0, ...ordered.splice(i, 1));
    void save({ ...settings!, fields: ordered });
  }
  function remove(field: FieldDefinition) {
    const remaining = fields.filter(item => item.key !== field.key);
    const groups = settings!.groups.filter(group =>
      remaining.some(item => (item.group || "Custom fields") === group.name));
    void save({ ...settings!, fields: remaining, groups });
  }
  const edit = (f: FieldDefinition) => { setEditing(f); setError(""); };
  return <div className="max-w-4xl space-y-4 text-sm">
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-lg font-semibold">Ticket fields</h2>
          <p className={muted}>Share structured values across tickets, pipelines and agents.</p></div>
        {canWrite && <button className={btnPrimary} disabled={busy} onClick={() => edit(fieldDefinition.parse({ label: "New field", key: "new_field", type: "text" }))}>
          <PlusIcon className="size-4" />Add field</button>}
      </div>
      {!fields.length && <p className="mt-5 rounded-lg border border-dashed border-slate-300 p-5 text-center text-slate-500 dark:border-neutral-700 dark:text-neutral-400">
        No custom fields yet. Add a field such as Implementation plan or QA passed.</p>}
      <ul className="mt-3 divide-y divide-slate-100 dark:divide-neutral-800">{fields.map((f, i) =>
        <li key={f.key} className="flex items-center gap-3 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{f.label} {f.required && "*"} {f.archived && "· Archived"} {f.dynamic && "· Dynamic"}</p>
            <p className={`${muted} truncate`}><code>{f.key}</code> · {f.type} · {f.group || "Custom fields"} · {boards.data?.find(b => b.id === f.boardId)?.name ?? "All boards"}</p>
          </div>
          {canWrite && <div className="flex items-center gap-1">
            <button className={btnSecondary} aria-label={`Move ${f.label} up`} disabled={!i || busy} onClick={() => move(i, -1)}><ChevronUpIcon className="size-4" /></button>
            <button className={btnSecondary} aria-label={`Move ${f.label} down`} disabled={i === fields.length - 1 || busy} onClick={() => move(i, 1)}><ChevronDownIcon className="size-4" /></button>
            <button className={btnSecondary} disabled={busy} onClick={() => edit(f)}>Edit</button>
            <button className="inline-flex h-9 cursor-pointer items-center justify-center rounded-md border border-slate-300 bg-white px-2.5 text-red-700 transition-colors hover:border-red-300 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-500 disabled:cursor-default disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900 dark:text-red-400 dark:hover:border-red-500/40 dark:hover:bg-red-500/10"
              aria-label={`Delete ${f.label}`} title="Delete field" disabled={busy}
              onClick={() => { setError(""); setDeleting(f); }}>
              <TrashIcon className="size-4" aria-hidden="true" />
            </button>
          </div>}
        </li>)}</ul>
      {!editing && !deleting && error && <Alert variant="error">{error}</Alert>}
    </section>
    <section className={`${card} space-y-4`}>
      <h2 className="font-semibold">Automation & storage</h2>
      <label className="flex items-center gap-2"><input type="checkbox" checked={settings.dynamic} disabled={busy || !canWrite}
        onChange={e => void save({ ...settings, dynamic: e.target.checked })} />Allow dynamic field creation</label>
      <p className={muted}>When a writer requests creation, Flowistry infers the field type from its first value. Edit a dynamic field to promote it.</p>
      <form key={settings.keepVersions} onSubmit={e => {
        e.preventDefault(); void save({ ...settings, keepVersions: Number(new FormData(e.currentTarget).get("versions")) });
      }} className="flex flex-wrap items-end gap-2">
        <label>Versions to keep per artifact key
          <input name="versions" className={`${inputCls} mt-1`} type="number" required min={0} max={1000} disabled={!canWrite || busy} defaultValue={settings.keepVersions} /></label>
        {canWrite && <button className={btnSecondary} disabled={busy}>Save retention</button>}
      </form>
      <p className={muted}>0 keeps all versions. Publishing removes older versions beyond this limit unless a ticket field references them.</p>
    </section>
    {editing && <DefinitionDialog field={editing} settings={settings} boards={boards.data ?? []} api={api} busy={busy} error={error}
      close={() => { setEditing(null); setError(""); }} save={save} />}
    {deleting && <Modal title={`Delete “${deleting.label}”?`}
      description="This removes the field from Ticket fields and clears its saved values from every ticket in this project. This cannot be undone."
      width="max-w-md" onClose={() => { if (!busy) { setDeleting(null); setError(""); } }}
      footer={<><button className={btnSecondary} disabled={busy} onClick={() => { setDeleting(null); setError(""); }}>Keep field</button>
        <button className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-red-600 px-3.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-red-500 disabled:cursor-default disabled:opacity-50"
          disabled={busy} onClick={() => remove(deleting)}>{busy ? "Deleting…" : "Delete field"}</button></>}>
      {error && <Alert variant="error">{error}</Alert>}
    </Modal>}
  </div>;
}

function DefinitionDialog({ field, settings, boards, api, busy, error, close, save }: {
  field: FieldDefinition; settings: FieldSettings; boards: { id: string; name: string }[]; api: ReturnType<FlowistryClient["tickets"]>;
  busy: boolean; error: string; close: () => void; save: (settings: FieldSettings) => Promise<void>;
}) {
  const existing = settings.fields.includes(field);
  const [f, set] = useState(existing ? field : { ...field, key: "", label: "" });
  const [keyEdited, setKeyEdited] = useState(existing);
  const [choices, setChoices] = useState(f.options.join(", "));
  const [initial, setInitial] = useState(displayValue(f.defaultValue, f.type === "json"));
  const [problem, setProblem] = useState("");
  const [groups, setGroups] = useState(settings.groups);
  const name = f.group.trim() || "Custom fields";
  const group = groups.find(g => g.name === name) ?? { name, sidebar: false, collapsed: false };
  const types = useResource(() => f.boardId ? api.types(f.boardId) : Promise.resolve([]), [api, f.boardId]);
  const options = choices.split(",").map(s => s.trim()).filter(Boolean);
  function submit() {
    setProblem("");
    try {
      const next = { ...f, group: f.group.trim(), options, defaultValue: undefined };
      const defaultValue = initial ? parseDraft([next], { [f.key]: initial })[f.key] : undefined;
      if (!existing && settings.fields.some(item => item.key === f.key)) throw new Error("This field key is already taken.");
      const def = fieldDefinition.safeParse({ ...next, defaultValue });
      if (!def.success) throw new Error(def.error.issues[0]?.message);
      void save({ ...settings, groups: groups.filter(g => g.name === name || settings.fields.some(item => (item.group || "Custom fields") === g.name)),
        fields: existing ? settings.fields.map(item => item.key === field.key ? def.data : item) : [...settings.fields, def.data] });
    } catch (err) { setProblem(err instanceof Error ? err.message : "Invalid field settings."); }
  }
  return <Modal title={existing ? "Edit ticket field" : "Add ticket field"} width="max-w-xl" onClose={() => { if (!busy) close(); }}
    footer={<><button className={btnSecondary} disabled={busy} onClick={close}>Cancel</button>
      <button className={btnPrimary} disabled={busy || !f.label.trim() || !f.key} onClick={submit}>{busy ? "Saving…" : "Save field"}</button></>}>
    <div className="space-y-3 text-sm">
      <label className="block">Display name<input autoFocus className={`${inputCls} mt-1`} value={f.label} maxLength={80}
        onChange={e => set({ ...f, label: e.target.value, ...(!keyEdited && { key: e.target.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 64) }) })} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Field key<input disabled={existing} className={`${inputCls} mt-1 font-mono`} value={f.key} onChange={e => { setKeyEdited(true); set({ ...f, key: e.target.value }); }} /></label>
        <label>Type<select disabled={existing} className={`${inputCls} mt-1`} value={f.type} onChange={e => {
          set({ ...f, type: e.target.value as FieldDefinition["type"] }); setInitial("");
        }}>{fieldTypes.map(t => <option key={t} value={t}>{t}</option>)}</select></label>
      </div>
      <p className={muted}>Key and type are permanent. Pipelines read this value as <code>fields.{f.key || "key"}</code>.</p>
      {["enum", "multi"].includes(f.type) && <label className="block">Choices, separated by commas<input className={`${inputCls} mt-1`} value={choices} onChange={e => setChoices(e.target.value)} /></label>}
      <label className="block">Description<input className={`${inputCls} mt-1`} value={f.description} maxLength={500} onChange={e => set({ ...f, description: e.target.value })} /></label>
      {!["artifact", "artifacts"].includes(f.type) && <FieldInput label="Default for new tickets" field={{ ...f, options }} value={initial} change={setInitial} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Board<select className={`${inputCls} mt-1`} value={f.boardId ?? ""} onChange={e => set({ ...f, boardId: e.target.value || undefined, typeId: undefined })}>
          <option value="">All boards</option>{boards.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label>Ticket type<select className={`${inputCls} mt-1`} disabled={!f.boardId} value={f.typeId ?? ""} onChange={e => set({ ...f, typeId: e.target.value || undefined })}>
          <option value="">All types</option>{types.data?.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      </div>
      <label className="block">Group<input list="ticket-field-groups" placeholder="Custom fields" className={`${inputCls} mt-1`} value={f.group} onChange={e => set({ ...f, group: e.target.value })} /></label>
      <datalist id="ticket-field-groups">{[...new Set(settings.fields.map(item => item.group))].map(g => <option key={g} value={g} />)}</datalist>
      <div className="grid gap-3 sm:grid-cols-2">
        {(["sidebar", "collapsed"] as const).map(key => <label key={key} className="flex items-center gap-2">
          <input type="checkbox" checked={group[key]} onChange={e => setGroups([...groups.filter(g => g.name !== name), { ...group, [key]: e.target.checked }])} />
          {key === "sidebar" ? "Group in sidebar" : "Group starts collapsed"}</label>)}
        {([["required", "Required"], ["card", "Show on cards"], ["human", "People can edit"], ["pipeline", "Pipelines can edit"],
          ["dynamic", "Dynamic field"], ["archived", "Archive field"]] as const).map(([key, text]) =>
          (key === "dynamic" ? field.dynamic : key !== "archived" || existing) && <label key={key} className="flex items-center gap-2">
            <input type="checkbox" checked={f[key]} onChange={e => set({ ...f, [key]: e.target.checked })} />{text}</label>)}
      </div>
      {(problem || error) && <Alert variant="error">{problem || error}</Alert>}
    </div>
  </Modal>;
}
