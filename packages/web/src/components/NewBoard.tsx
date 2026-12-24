import MarkdownField from "./MarkdownField.js";
import { useState } from "react";
import type { FlowistryClient, TicketStatusColor, TicketStatusIcon } from "@flowistry/core";
import { StatusStylePicker } from "./StatusIcon.js";
import Modal from "./Modal.js";
import Alert from "./Alert.js";
import { btnPrimary, btnSecondary, inputCls, apiErrorMessage } from "./ui.js";

export default function NewBoard({ api, close, created }: {
  api: ReturnType<FlowistryClient["boards"]>; close: () => void; created: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [icon, setIcon] = useState<TicketStatusIcon>("kanban");
  const [color, setColor] = useState<TicketStatusColor>("indigo");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    if (busy || !name.trim()) return;
    setBusy(true); setError("");
    try {
      const board = await api.create({ name: name.trim(), description: description.trim(), icon, color });
      created(board.id);
    } catch (err) { setError(apiErrorMessage(err)); setBusy(false); }
  }
  return <Modal title="New board" onClose={() => { if (!busy) close(); }}
    footer={<><button className={btnSecondary} disabled={busy} onClick={close}>Cancel</button>
      <button className={btnPrimary} disabled={busy || !name.trim()} onClick={() => void submit()}>{busy ? "Creating…" : "Create board"}</button></>}>
    <div className="flex items-end gap-2">
      <StatusStylePicker name={icon} color={color} disabled={busy} label="Choose board icon and color"
        onChange={p => { if (p.icon) setIcon(p.icon); if (p.color) setColor(p.color); }} />
      <label className="flex-1 text-sm">Board name<input className={`${inputCls} mt-1`} autoFocus disabled={busy}
        maxLength={60} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Releases"
        onKeyDown={e => { if (e.key === "Enter") void submit(); }} /></label>
    </div>
    <div className="mt-3 text-sm">Description<MarkdownField className="mt-1" label="Description" disabled={busy}
      maxLength={2000} value={description} placeholder="Optional" onChange={setDescription} /></div>
    {error && <Alert variant="error">{error}</Alert>}
  </Modal>;
}
