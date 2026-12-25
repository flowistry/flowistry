import { useMemo, useState, type FormEvent } from "react";
import {
  llmProviderInputSchema, MAX_LLM_PROVIDERS, OPENCODE_GO_BASE_URL,
  type LlmProviderKind, type LlmProviderPreset, type LlmProviderSettings, type FlowistryClient,
} from "@flowistry/core";
import { useResource } from "../useResource.js";
import Alert from "./Alert.js";
import Modal from "./Modal.js";
import Checkbox from "./Checkbox.js";
import { Select } from "./Select.js";
import { PlusIcon } from "./icons.js";
import { apiErrorMessage, btnDanger, btnDangerSolid, btnPrimary, btnSecondary, inputCls, Loading } from "./ui.js";

type SettingsApi = ReturnType<FlowistryClient["settings"]>;

export default function LlmProvidersPanel({ client, canWrite }: { client: FlowistryClient; canWrite: boolean }) {
  const api = useMemo(() => client.settings(), [client]);
  const resource = useResource(() => api.listLlmProviders(), [api]);
  const [editing, setEditing] = useState<LlmProviderPreset | null | undefined>();
  const [removing, setRemoving] = useState<LlmProviderPreset | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ variant: "info" | "error"; text: string } | null>(null);

  async function perform(action: string, operation: () => Promise<string>) {
    setBusy(action);
    setMessage(null);
    try {
      setMessage({ variant: "info", text: await operation() });
    } catch (err) {
      setMessage({ variant: "error", text: apiErrorMessage(err) });
      resource.reload();
    } finally {
      setBusy(null);
    }
  }

  const settings = resource.data;
  return <section className="max-w-4xl rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">LLM providers</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">Save providers for Agent and LLM Call nodes.</p>
      </div>
      {canWrite && settings !== undefined && <button className={btnPrimary}
        disabled={busy !== null || settings.providers.length >= MAX_LLM_PROVIDERS}
        onClick={() => { setMessage(null); setEditing(null); }}>
        <PlusIcon aria-hidden="true" className="size-4" />Add provider
      </button>}
    </div>
    <div className="mt-4 space-y-3">
      {resource.error !== null && <Alert variant="error">{resource.error}</Alert>}
      {settings === undefined && resource.error === null && <Loading label="Loading LLM providers…" />}
      {settings?.providers.length === 0 && <p className="rounded-lg border border-dashed border-slate-200 p-4 text-sm text-slate-500 dark:border-neutral-700 dark:text-neutral-400">
        No providers configured. Add a provider to run LLM nodes.
      </p>}
      {message !== null && <Alert variant={message.variant}>{message.text}</Alert>}
      {settings !== undefined && settings.providers.length > 0 && <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 dark:divide-neutral-800 dark:border-neutral-800">
        {settings.providers.map(provider => {
          const isDefault = provider.id === settings.defaultProviderId;
          return <li key={provider.id} className="flex flex-wrap items-start justify-between gap-4 p-4">
            <div className="min-w-0 flex-1 basis-56">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h3 className="break-words text-sm font-semibold [overflow-wrap:anywhere]">{provider.name}</h3>
                {isDefault && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">Instance default</span>}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
                {provider.kind === "opencode-go" ? "OpenCode Go" : "OpenAI Compatible"}
                <span className="ml-2 break-all font-mono">{provider.baseUrl}</span>
              </p>
              <ul aria-label="Models" className="mt-2 flex flex-wrap gap-1.5">
                {provider.models.map((model, index) => <li key={index}
                  className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full border border-slate-200 px-2 py-0.5 text-xs dark:border-neutral-700">
                  <span className="break-all">{model}</span>
                  {index === 0 && <span className="shrink-0 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">default</span>}
                </li>)}
              </ul>
            </div>
            {canWrite && <div className="flex flex-wrap gap-1.5">
              {!isDefault && <button className={btnSecondary} disabled={busy !== null}
                onClick={() => void perform("default", async () => {
                  resource.setData(await api.setDefaultLlmProvider(provider.id));
                  return provider.name + " is now the instance default.";
                })}>Make default</button>}
              <button className={btnSecondary} disabled={busy !== null}
                onClick={() => void perform(provider.id, async () => {
                  const { reply } = await api.testLlmProvider(provider.id);
                  return provider.name + " replied “" + reply + "”.";
                })}>{busy === provider.id ? "Testing…" : "Test"}</button>
              <button className={btnSecondary} disabled={busy !== null}
                onClick={() => { setMessage(null); setEditing(provider); }}>Edit</button>
              <button className={btnDanger} disabled={busy !== null}
                onClick={() => { setMessage(null); setRemoving(provider); }}>Remove</button>
            </div>}
          </li>;
        })}
      </ul>}
    </div>
    {editing !== undefined && <ProviderEditor current={editing} api={api} onClose={() => { setEditing(undefined); resource.reload(); }}
      onSaved={saved => { resource.setData(saved); setEditing(undefined); }} />}
    {removing !== null && <Modal title="Remove provider" onClose={() => setRemoving(null)}
      footer={<>
        <button className={btnSecondary} onClick={() => setRemoving(null)}>Cancel</button>
        <button className={btnDangerSolid} onClick={() => {
          const provider = removing;
          setRemoving(null);
          void perform("remove", async () => {
            resource.setData(await api.deleteLlmProvider(provider.id, provider.revision));
            return provider.name + " was removed.";
          });
        }}>Remove provider</button>
      </>}>
      <p className="text-sm">Remove the <strong>{removing.name}</strong> preset and its saved credentials?</p>
    </Modal>}
  </section>;
}

function ProviderEditor({ current, api, onClose, onSaved }: {
  current: LlmProviderPreset | null;
  api: SettingsApi;
  onClose: () => void;
  onSaved: (settings: LlmProviderSettings) => void;
}) {
  const [name, setName] = useState(current?.name ?? "");
  const [kind, setKind] = useState<LlmProviderKind>(current?.kind ?? "openai-compatible");
  const [customBaseUrl, setCustomBaseUrl] = useState(current?.kind === "openai-compatible" ? current.baseUrl : "");
  const isOpenCodeGo = kind === "opencode-go";
  const baseUrl = isOpenCodeGo ? OPENCODE_GO_BASE_URL : customBaseUrl;
  const [models, setModels] = useState(current?.models.join("\n") ?? "");
  const [key, setKey] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formId = "llm-provider-form";
  const hasKey = current?.hasKey === true;
  const endpointChanged = current !== null && URL.canParse(current.baseUrl) && URL.canParse(baseUrl.trim())
    && new URL(current.baseUrl).origin !== new URL(baseUrl.trim()).origin;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = llmProviderInputSchema.safeParse({
      kind, name, baseUrl,
      models: models.split("\n").map(model => model.trim()).filter(Boolean),
      apiKey: clearKey ? null : key,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the provider settings.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const settings = current === null ? await api.createLlmProvider(parsed.data)
        : await api.updateLlmProvider(current.id, { ...parsed.data, revision: current.revision });
      onSaved(settings);
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return <Modal title={current === null ? "Add LLM provider" : "Edit LLM provider"} onClose={() => { if (!busy) onClose(); }}
    footer={<>
      <button className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy} form={formId} type="submit">{busy ? "Saving…" : "Save provider"}</button>
    </>}>
    <form id={formId} onSubmit={e => void submit(e)}>
      <fieldset disabled={busy} className="space-y-3">
        <label className="block text-sm">Preset name
          <input required className={inputCls + " mt-1"} autoFocus value={name} maxLength={80}
            placeholder="OpenAI or Local models" onChange={e => setName(e.target.value)} />
        </label>
        <label className="block text-sm">Provider type
          <Select className="mt-1" label="Provider type" value={kind}
            onChange={value => {
              setKind(value === "opencode-go" ? "opencode-go" : "openai-compatible");
              setClearKey(false);
            }}
            options={[
              { value: "openai-compatible", label: "OpenAI Compatible" },
              { value: "opencode-go", label: "OpenCode Go" },
            ]} />
        </label>
        <label className="block text-sm">Base URL
          <input required type="url" className={inputCls + " mt-1"} value={baseUrl} readOnly={isOpenCodeGo}
            placeholder="https://api.openai.com/v1" onChange={e => setCustomBaseUrl(e.target.value)} />
        </label>
        <label className="block text-sm">Models
          <textarea required className={inputCls + " mt-1 font-mono"} value={models} rows={4}
            placeholder={isOpenCodeGo ? "deepseek-v4.1-flash-fast" : "gpt-4o-mini"} onChange={e => setModels(e.target.value)} />
          <span className="mt-1 block text-xs text-slate-500 dark:text-neutral-400">Enter one model ID per line. The first is the default.</span>
        </label>
        <label className="block text-sm">API key {!isOpenCodeGo && <span className="text-slate-500 dark:text-neutral-400">(optional)</span>}
          <input type="password" autoComplete="new-password" className={inputCls + " mt-1"} value={key}
            required={isOpenCodeGo && (!hasKey || endpointChanged)} disabled={clearKey} maxLength={300}
            placeholder={hasKey && !endpointChanged ? "Leave blank to keep the saved key" : isOpenCodeGo ? "oc_sk_…" : undefined}
            onChange={e => setKey(e.target.value)} />
        </label>
        {hasKey && endpointChanged && key.trim() === "" && <Alert variant="info">Changing the endpoint origin clears the saved key. Enter a key for the new origin if needed.</Alert>}
        {hasKey && !isOpenCodeGo && <Checkbox checked={clearKey} disabled={busy}
          onChange={setClearKey} label="Clear saved API key" description="Remove the stored key for this provider." />}
        {error !== null && <Alert variant="error">{error}</Alert>}
      </fieldset>
    </form>
  </Modal>;
}
