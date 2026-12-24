import { useMemo, useState } from "react";
import {
  actionContextFields, actionKey, manualInputNodes, ticketActionSchema, triggerFields,
  type FlowistryClient, type SavedAction, type TicketAction, type TriggerField,
} from "@flowistry/core";
import { useResource } from "../useResource.js";
import { ActionLabel } from "./TicketActions.js";
import ActionEditor, { blankAction } from "./ActionEditor.js";
import { PlusIcon } from "./icons.js";
import Alert from "./Alert.js";
import Modal from "./Modal.js";
import { apiErrorMessage, btnDanger, btnDangerSolid, btnPrimary, btnSecondary, Loading } from "./ui.js";

type Props = { client: FlowistryClient; org: string; project: string; boardId: string; canWrite: boolean };
const muted = "text-xs text-slate-500 dark:text-neutral-400";
export default function BoardActions(props: Props) {
  const { client, org, project, boardId, canWrite } = props;
  const boards = useMemo(() => client.boards(org, project), [client, org, project]);
  const actions = useResource(() => boards.actions(boardId), [boards, boardId]);
  const [editing, setEditing] = useState<SavedAction | "new" | null>(null);
  const [removing, setRemoving] = useState<SavedAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    if (!removing) return;
    setBusy(true);
    try { await boards.removeAction(boardId, removing); }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); setRemoving(null); actions.reload(); }
  }
  return <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-lg font-semibold">Actions</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">Launch a pipeline from matching tickets on this board.</p></div>
      {canWrite && <button className={btnSecondary} onClick={() => { setError(""); actions.reload(); setEditing("new"); }}>
        <PlusIcon className="size-4" />Add action</button>}
    </div>
    {(error || actions.error) && <Alert variant="error">{error || actions.error}</Alert>}
    {actions.data?.map(a => <div key={a.id} className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3 dark:border-neutral-800">
      <ActionLabel action={a} />
      <span className={`flex-1 ${muted}`}><code className="break-all">{a.key}</code> · {a.statusIds.length ? `${a.statusIds.length} selected columns` : "All columns"} · {a.typeIds.length ? `${a.typeIds.length} selected types` : "All types"}</span>
      {canWrite && <><button className={btnSecondary} onClick={() => { setError(""); setEditing(a); }}>Edit</button>
        <button className={btnDanger} onClick={() => { setError(""); setRemoving(a); }}>Remove</button></>}
    </div>)}
    {editing && <Editor {...props} taken={actions.data} original={editing === "new" ? null : editing} onClose={() => setEditing(null)}
      save={async action => { await boards.saveAction(boardId, action, editing === "new" ? undefined : editing.revision);
        actions.reload(); setEditing(null); }} />}
    {removing && <Modal title={`Remove “${removing.label}”?`} onClose={() => { if (!busy) setRemoving(null); }}
      footer={<><button className={btnSecondary} disabled={busy} onClick={() => setRemoving(null)}>Cancel</button>
        <button className={btnDangerSolid} disabled={busy} onClick={() => void remove()}>Remove action</button></>}>
      Removes the board default. Ticket overrides and previous runs stay available.
    </Modal>}
  </section>;
}

function Filters({ label, selected, options, onChange }: {
  label: string; selected: string[]; options: { id: string; name: string }[]; onChange: (ids: string[]) => void;
}) {
  const missing = selected.filter(id => !options.some(o => o.id === id));
  return <fieldset>
    <legend className="mb-2 font-medium">{label} <span className={muted}>{selected.length ? "Selected only" : "All"}</span></legend>
    <div className="flex flex-wrap gap-2">
      {[...options, ...missing.map(id => ({ id, name: "Removed · uncheck to clear" }))].map(item =>
        <label key={item.id} className="flex cursor-pointer items-center gap-2 rounded-md border border-slate-200 px-2 py-1.5 text-xs dark:border-neutral-700">
          <input type="checkbox" className="accent-indigo-600" checked={selected.includes(item.id)}
            onChange={e => onChange(e.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))} />{item.name}
        </label>)}
    </div>
  </fieldset>;
}

function Editor({ client, org, project, boardId, original, taken, save, onClose }: Props & {
  taken: SavedAction[] | undefined; original: SavedAction | null; save: (a: TicketAction) => Promise<void>; onClose: () => void;
}) {
  const [draft, setDraft] = useState<TicketAction>(original ?? blankAction);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tickets = useMemo(() => client.tickets(org, project), [client, org, project]);
  const pipelines = useMemo(() => client.pipelines(org, project), [client, org, project]);
  const choices = useResource(() => pipelines.list(), [pipelines]);
  const statuses = useResource(() => tickets.statuses(boardId), [tickets, boardId]);
  const types = useResource(() => tickets.types(boardId), [tickets, boardId]);
  const samples = useResource(() => tickets.list(boardId), [tickets, boardId]);
  const target = useResource(async () => draft.pipelineId ? pipelines.get(draft.pipelineId) : null, [pipelines, draft.pipelineId]);
  const available = choices.data?.filter(p => p.state === "enabled") ?? [];
  const pipeline = target.data?.id === draft.pipelineId ? target.data : null;
  const inputs = pipeline ? manualInputNodes(pipeline.graph) : [];
  const node = inputs.find(n => n.id === draft.inputNodeId);
  const fields = triggerFields(node);
  const params: TriggerField[] = node ? fields.filter(f => !actionContextFields.includes(f.name)) : [];
  const contextNames = fields.map(f => f.name).filter(name => actionContextFields.includes(name));
  const loadError = choices.error || statuses.error || types.error || target.error;
  const disabled = busy;
  const conflict = !!taken?.some(a => a.key === draft.key.trim() && a.id !== original?.id);
  function patch(changes: Partial<TicketAction>) {
    setDraft(prev => ({ ...prev, ...changes })); setError("");
  }
  async function submit() {
    const result = ticketActionSchema.safeParse(draft);
    if (!result.success) {
      const issue = result.error.issues[0]!;
      setError(issue.path.join(".") + " — " + issue.message);
      return;
    }
    setBusy(true);
    try { await save(result.data); }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  return <Modal title={original ? "Edit action" : "New board action"} width="max-w-2xl" stickyFooter
    onClose={() => { if (!disabled) onClose(); }} footer={<>
      <button className={btnSecondary} disabled={disabled} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={disabled || !taken || conflict || !actionKey.safeParse(draft.key).success || !node || pipeline?.state !== "enabled" || !draft.label.trim() || !draft.key || !!loadError}
        onClick={() => void submit()}>{busy ? "Saving…" : "Save action"}</button></>}>
    <fieldset disabled={disabled} className="min-w-0 space-y-5 text-sm">
      <ActionEditor resources={{ client, org, project }} draft={draft} change={patch} params={params}
        contextNames={contextNames}
        pipelines={available} entries={inputs.map(n => ({ id: n.id, label: inputs.filter(i => i.label === n.label).length > 1 ? n.label + " · " + n.id : n.label }))}
        lockedKey={!!original} conflict={conflict} checking={!taken} samples={samples.data ?? []}
        filter={<>
          <Filters label="Columns" options={statuses.data ?? []} selected={draft.statusIds} onChange={statusIds => patch({ statusIds })} />
          <Filters label="Ticket types" options={types.data ?? []} selected={draft.typeIds} onChange={typeIds => patch({ typeIds })} />
        </>} />
      {loadError && <Alert variant="error">{loadError}</Alert>}
      {!choices.data && !loadError && <Loading label="Loading pipelines…" />}
      {choices.data && !available.length && <p>Enable a pipeline with a Pipeline input node first.</p>}
      {pipeline && !inputs.length && <p>Add a Pipeline input node to this pipeline first.</p>}
      {pipeline && pipeline.state !== "enabled" && <p>Choose an enabled pipeline.</p>}
      {error && <Alert variant="error">{error}</Alert>}
    </fieldset>
  </Modal>;
}
