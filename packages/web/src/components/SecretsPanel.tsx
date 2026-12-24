import { useMemo, useState } from "react";
import {
  SECRET_KIND_LABELS, secretKinds,
  type CreateSecretRequest, type FlowistryClient, type Secret, type SecretKind, type UpdateSecretRequest,
} from "@flowistry/core";
import Alert from "./Alert.js";
import DeleteConfirmModal from "./DeleteConfirmModal.js";
import Modal from "./Modal.js";
import { Select } from "./Select.js";
import { HistoryIcon, PlusIcon, RenameIcon, ShieldCheckIcon, TrashIcon } from "./icons.js";
import { apiErrorMessage, btnPrimary, btnSecondary, formatRelative, inputCls, Loading } from "./ui.js";
import { useResource } from "../useResource.js";

interface Props {
  client: FlowistryClient;
  /** Org slug. */
  org: string;
  /** Project id/slug when managing project-scoped secrets; omitted for org-wide secrets. */
  project?: string;
  canWrite: boolean;
  scopeLabel: "organization" | "project";
}

const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900";
const namePattern = /^[a-z0-9][a-z0-9._-]{0,79}$/;

/**
 * Write-only secret manager shared by Org Settings and Project Settings. Values enter once
 * (create or rotate); the API returns metadata and a recognition hint only.
 */
export default function SecretsPanel({ client, org, project, canWrite, scopeLabel }: Props) {
  const api = useMemo(
    () => (project === undefined ? client.secrets(org) : client.projectSecrets(org, project)),
    [client, org, project],
  );
  const list = useResource(api.list, [api]);
  const [modal, setModal] = useState<
    | { kind: "create" }
    | { kind: "edit"; secret: Secret }
    | { kind: "rotate"; secret: Secret }
    | { kind: "history"; secret: Secret }
    | { kind: "delete"; secret: Secret }
    | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setActionError(null);
    try { await action(); list.reload(); setModal(null); }
    catch (err) { setActionError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  const closeModal = () => { if (!busy) { setModal(null); setActionError(null); } };

  return <section className={card}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <ShieldCheckIcon aria-hidden="true" className="size-5 text-indigo-500 dark:text-indigo-400" />
          {scopeLabel === "organization" ? "Organization secrets" : "Project secrets"}
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-neutral-400">
          Write-only credentials encrypted at rest. Values are never returned by the API, written to
          run traces or embedded in pipelines. Rotating adds a new version and keeps references intact.
        </p>
      </div>
      {canWrite && <button className={btnPrimary} disabled={busy} onClick={() => { setActionError(null); setModal({ kind: "create" }); }}>
        <PlusIcon aria-hidden="true" className="size-4" />Add secret
      </button>}
    </div>

    {list.error !== null ? <div className="mt-4"><Alert variant="error">{list.error}</Alert></div>
      : list.data === undefined ? <Loading label="Loading secrets…" />
      : list.data.length === 0 ? (
        <div className="mt-5 rounded-lg border border-dashed border-slate-300 px-5 py-8 text-center dark:border-neutral-700">
          <ShieldCheckIcon aria-hidden="true" className="mx-auto size-8 text-slate-300 dark:text-neutral-600" />
          <p className="mt-2 text-sm font-medium text-slate-700 dark:text-neutral-200">No secrets yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500 dark:text-neutral-400">
            Add an API key, token or connection string here. Pipelines and connectors reference it by
            ID, so the value never has to be pasted into a flow.
          </p>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[46rem] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-neutral-700 dark:text-neutral-400">
                <th className="py-2 pr-4 font-semibold">Name</th>
                <th className="py-2 pr-4 font-semibold">Kind</th>
                <th className="py-2 pr-4 font-semibold">Value</th>
                <th className="py-2 pr-4 font-semibold">Version</th>
                <th className="py-2 pr-4 font-semibold">Updated</th>
                <th className="py-2 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-neutral-800">
              {list.data.map(secret => <tr key={secret.id}>
                <td className="max-w-[16rem] py-3 pr-4 align-top">
                  <p className="truncate font-mono text-xs font-medium text-slate-900 dark:text-neutral-100">{secret.name}</p>
                  {secret.description !== "" && <p className="mt-0.5 line-clamp-2 text-xs text-slate-500 dark:text-neutral-400">{secret.description}</p>}
                </td>
                <td className="py-3 pr-4 align-top">
                  <span className="whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">
                    {SECRET_KIND_LABELS[secret.kind]}
                  </span>
                </td>
                <td className="whitespace-nowrap py-3 pr-4 align-top font-mono text-xs text-slate-500 dark:text-neutral-400"
                  title="Encrypted at rest; the full value is never shown">
                  ••••••••{secret.valueHint ?? ""}
                </td>
                <td className="whitespace-nowrap py-3 pr-4 align-top text-xs tabular-nums text-slate-600 dark:text-neutral-300">
                  v{secret.version}
                </td>
                <td className="whitespace-nowrap py-3 pr-4 align-top text-xs text-slate-500 dark:text-neutral-400"
                  title={new Date(secret.updatedAt).toLocaleString()}>
                  {formatRelative(secret.updatedAt)}
                </td>
                <td className="py-3 align-top">
                  <div className="flex flex-wrap justify-end gap-1">
                    <button className={actionBtn} disabled={busy} onClick={() => { setActionError(null); setModal({ kind: "history", secret }); }}>
                      <HistoryIcon aria-hidden="true" className="size-3.5" />History
                    </button>
                    {canWrite && <>
                      <button className={actionBtn} disabled={busy} onClick={() => { setActionError(null); setModal({ kind: "rotate", secret }); }}>
                        Rotate
                      </button>
                      <button className={actionBtn} disabled={busy} onClick={() => { setActionError(null); setModal({ kind: "edit", secret }); }}>
                        <RenameIcon aria-hidden="true" className="size-3.5" />Edit
                      </button>
                      <button className={`${actionBtn} text-red-600 hover:border-red-300 hover:bg-red-50 dark:text-red-400 dark:hover:border-red-500/40 dark:hover:bg-red-500/10`}
                        disabled={busy} onClick={() => { setActionError(null); setModal({ kind: "delete", secret }); }}>
                        <TrashIcon aria-hidden="true" className="size-3.5" />Delete
                      </button>
                    </>}
                  </div>
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>
      )}

    {modal?.kind === "create" && <CreateSecretModal busy={busy} error={actionError} onClose={closeModal}
      onCreate={input => run(async () => { await api.create(input); })} />}
    {modal?.kind === "edit" && <EditSecretModal secret={modal.secret} busy={busy} error={actionError} onClose={closeModal}
      onSave={input => run(async () => { await api.update(modal.secret.id, input); })} />}
    {modal?.kind === "rotate" && <RotateSecretModal secret={modal.secret} busy={busy} error={actionError} onClose={closeModal}
      onRotate={value => run(async () => { await api.rotate(modal.secret.id, { value }); })} />}
    {modal?.kind === "history" && <SecretHistoryModal secret={modal.secret} api={api} onClose={closeModal} />}
    {modal?.kind === "delete" && <DeleteConfirmModal
      title="Delete secret"
      entitySlug={modal.secret.name}
      description={`“${modal.secret.name}” and every stored version will be deleted permanently.`}
      warning="Anything still referencing this secret will fail until it is pointed at a new one."
      confirmLabel="Delete secret"
      busy={busy}
      error={actionError}
      onClose={() => { if (!busy) { setModal(null); setActionError(null); } }}
      onConfirm={() => void run(async () => { await api.remove(modal.secret.id); })}
    />}
  </section>;
}

const actionBtn = "inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-slate-200 px-2 text-xs font-medium text-slate-600 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700 disabled:cursor-default disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-300 dark:hover:border-indigo-400/40 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300";

function NameField({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled: boolean }) {
  const trimmed = value.trim();
  const hint = trimmed === "" ? null
    : !namePattern.test(trimmed) ? "Use lowercase letters, digits, dots, dashes and underscores; start with a letter or digit."
    : null;
  return <label className="block text-sm">Name
    <input className={`${inputCls} mt-1 font-mono`} autoFocus maxLength={80} disabled={disabled}
      value={value} placeholder="github-token" spellCheck={false} autoComplete="off"
      onChange={e => onChange(e.target.value)} />
    <span className={`mt-1 block text-xs ${hint === null ? "text-slate-400 dark:text-neutral-500" : "text-amber-600 dark:text-amber-400"}`}>
      {hint ?? "Stable handle used in references and audit events."}
    </span>
  </label>;
}

function KindField({ value, onChange, disabled }: { value: SecretKind; onChange: (v: SecretKind) => void; disabled: boolean }) {
  return <label className="block text-sm">Kind
    <Select className="mt-1" label="Kind" value={value} disabled={disabled}
      onChange={next => onChange(next as SecretKind)}
      options={secretKinds.map(kind => ({ value: kind, label: SECRET_KIND_LABELS[kind] }))} />
  </label>;
}

function DescriptionField({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled: boolean }) {
  return <label className="block text-sm">Description <span className="text-slate-400 dark:text-neutral-500">(optional)</span>
    <input className={`${inputCls} mt-1`} maxLength={500} disabled={disabled} value={value}
      placeholder="What this credential is used for" onChange={e => onChange(e.target.value)} />
  </label>;
}

function ValueField({ kind, value, onChange, disabled }: {
  kind: SecretKind; value: string; onChange: (v: string) => void; disabled: boolean;
}) {
  const multiline = kind === "private_key" || kind === "connection_string";
  return <div className="text-sm">
    <label className="block">Value
      {multiline
        ? <textarea className={`${inputCls} mt-1 h-24 py-2 font-mono text-xs leading-5`} rows={4} maxLength={32_768}
            disabled={disabled} value={value} spellCheck={false} autoComplete="off"
            placeholder="Paste the secret value" onChange={e => onChange(e.target.value)} />
        : <input type="password" className={`${inputCls} mt-1 font-mono`} maxLength={32_768}
            disabled={disabled} value={value} spellCheck={false} autoComplete="new-password"
            placeholder="Paste the secret value" onChange={e => onChange(e.target.value)} />}
    </label>
    <p className="mt-1 text-xs text-slate-400 dark:text-neutral-500">
      Write-only: Flowistry encrypts this at rest and never returns it. Leading and trailing spaces are preserved.
    </p>
  </div>;
}

function CreateSecretModal({ busy, error, onClose, onCreate }: {
  busy: boolean; error: string | null; onClose: () => void;
  onCreate: (input: CreateSecretRequest) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<SecretKind>("api_key");
  const [description, setDescription] = useState("");
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const validName = namePattern.test(name.trim());
  const valid = validName && value.length > 0;
  function save() {
    setTouched(true);
    if (!valid || busy) return;
    void onCreate({
      name: name.trim(), kind, value,
      ...(description.trim() !== "" ? { description: description.trim() } : {}),
    });
  }
  return <Modal title="Add secret"
    description="Store a credential once. Pipelines and connectors will reference it by ID."
    onClose={onClose}
    footer={<><button className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy || !valid} onClick={save}>{busy ? "Saving…" : "Add secret"}</button></>}>
    <div className="space-y-3">
      <NameField value={name} onChange={setName} disabled={busy} />
      <div className="grid gap-3 sm:grid-cols-2">
        <KindField value={kind} onChange={setKind} disabled={busy} />
        <DescriptionField value={description} onChange={setDescription} disabled={busy} />
      </div>
      <ValueField kind={kind} value={value} onChange={setValue} disabled={busy} />
      {touched && !validName && <Alert variant="warning">Choose a valid secret name before saving.</Alert>}
      {error !== null && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}

function EditSecretModal({ secret, busy, error, onClose, onSave }: {
  secret: Secret; busy: boolean; error: string | null; onClose: () => void;
  onSave: (input: UpdateSecretRequest) => Promise<void>;
}) {
  const [name, setName] = useState(secret.name);
  const [kind, setKind] = useState<SecretKind>(secret.kind);
  const [description, setDescription] = useState(secret.description);
  const dirty = name.trim() !== secret.name || kind !== secret.kind || description.trim() !== secret.description;
  const valid = namePattern.test(name.trim()) && dirty;
  function save() {
    if (!valid || busy) return;
    void onSave({ name: name.trim(), kind, description: description.trim() });
  }
  return <Modal title={`Edit ${secret.name}`}
    description="Changing metadata does not rotate the stored value."
    onClose={onClose}
    footer={<><button className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy || !valid} onClick={save}>{busy ? "Saving…" : "Save changes"}</button></>}>
    <div className="space-y-3">
      <NameField value={name} onChange={setName} disabled={busy} />
      <div className="grid gap-3 sm:grid-cols-2">
        <KindField value={kind} onChange={setKind} disabled={busy} />
        <DescriptionField value={description} onChange={setDescription} disabled={busy} />
      </div>
      {error !== null && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}

function RotateSecretModal({ secret, busy, error, onClose, onRotate }: {
  secret: Secret; busy: boolean; error: string | null; onClose: () => void;
  onRotate: (value: string) => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const nextVersion = secret.version + 1;
  return <Modal title={`Rotate ${secret.name}`}
    description={`Creates version ${nextVersion} and retires version ${secret.version}. References keep using this secret.`}
    onClose={onClose}
    footer={<><button className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy || value.length === 0} onClick={() => void onRotate(value)}>
        {busy ? "Rotating…" : `Save version ${nextVersion}`}</button></>}>
    <div className="space-y-3">
      <ValueField kind={secret.kind} value={value} onChange={setValue} disabled={busy} />
      <p className="text-xs text-slate-500 dark:text-neutral-400">
        The previous version's ciphertext is kept historically but marked retired; it no longer resolves.
      </p>
      {error !== null && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}

function SecretHistoryModal({ secret, api, onClose }: {
  secret: Secret;
  api: { versions: (id: string) => Promise<import("@flowistry/core").SecretVersion[]> };
  onClose: () => void;
}) {
  const versions = useResource(() => api.versions(secret.id), [api, secret.id]);
  return <Modal title={`History · ${secret.name}`} description="Version metadata only; values are never returned."
    onClose={onClose} width="max-w-lg">
    {versions.error !== null ? <Alert variant="error">{versions.error}</Alert>
      : versions.data === undefined ? <Loading label="Loading versions…" />
      : <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
        {versions.data.map(v => <li key={v.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
          <span className="flex items-center gap-2">
            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700 dark:bg-neutral-800 dark:text-neutral-200">v{v.version}</span>
            {v.retiredAt === null
              ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400">active</span>
              : <span className="text-xs text-slate-400 dark:text-neutral-500">retired {new Date(v.retiredAt).toLocaleString()}</span>}
          </span>
          <span className="text-xs text-slate-500 dark:text-neutral-400">created {new Date(v.createdAt).toLocaleString()}</span>
        </li>)}
      </ul>}
  </Modal>;
}
