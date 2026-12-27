import MarkdownEditor from "./MarkdownEditor.js";
import CommentBody from "./CommentBody.js";
import { Select } from "./Select.js";
import Checkbox from "./Checkbox.js";
import { useEffect, useState, type ReactNode } from "react";
import {
  ACTION_DESCRIPTION_LIMIT, actionFormSchema, actionKey, actionMatches, generatedActionKey,
  type ActionForm, type ActionInputConfig, type TicketAction, type TriggerField,
  type Ticket, type PipelineSummary,
} from "@flowistry/core";
import { ActionLabel } from "./TicketActions.js";
import { ActionFields, fieldsProblem, type ActionResources } from "./ActionForm.js";
import { seedRunValues } from "./PipelineField.js";
import { StatusStylePicker } from "./StatusIcon.js";
import { CheckIcon, CopyIcon } from "./icons.js";
import { inputCls, textareaCls } from "./ui.js";

const paired = "grid grid-cols-[repeat(auto-fit,minmax(min(100%,12.5rem),1fr))] gap-3 *:row-span-2 *:grid *:grid-rows-subgrid *:gap-y-0";
const muted = "text-xs text-slate-500 dark:text-neutral-400";
const panel = "space-y-3 rounded-lg border border-slate-200 p-3 dark:border-neutral-700";
const small = "cursor-pointer rounded-md p-1.5 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-neutral-700";
const fieldTypeLabel: Record<TriggerField["type"], string> = {
  text: "Text", markdown: "Text (markdown)", number: "Number", boolean: "Yes / No", image: "Image", date: "Date",
};
export const blankAction: TicketAction = { key: "", label: "", description: "", icon: "zap", color: "indigo",
  order: 10, pipelineId: "", inputNodeId: "", confirmation: "", repeat: "always", statusIds: [], typeIds: [] };
export const blankForm = actionFormSchema.parse({});

export type ControlRenderer = (port: string, label: string, element: ReactNode, list: boolean,
  options?: { wrap?: (field: ReactNode) => ReactNode; multiline?: boolean }) => ReactNode;
export interface ActionEditorProps {
  resources: ActionResources; draft: TicketAction; change: (patch: Partial<TicketAction>) => void;
  /** Fields of the selected Pipeline input, excluding context fields filled by the server. */
  contextNames: string[]; params: TriggerField[]; pipelines: PipelineSummary[]; entries: { id: string; label: string; caption?: string }[];
  lockedKey?: boolean; conflict?: boolean; checking?: boolean;
  filter?: ReactNode; samples: Ticket[]; currentTicket?: string | undefined;
  render?: ControlRenderer; target?: ReactNode;
  resolved?: TicketAction; unresolved?: string[]; expressionKey?: boolean;
  /** Node editor: per-input presets stored on the graph node and evaluated when the node runs. */
  actionInputs?: Readonly<Record<string, ActionInputConfig>> | undefined;
  onActionInputChange?: ((name: string, config: ActionInputConfig | undefined) => void) | undefined;
  renderActionInput?: ((field: TriggerField, config: ActionInputConfig,
    onChange: (config: ActionInputConfig) => void) => ReactNode) | undefined;
}

function Preview({ draft, fields, resources }: {
  draft: TicketAction; fields: TriggerField[]; resources: ActionResources;
}) {
  const form = draft.form ?? blankForm;
  const presetValues = draft.presetValues ?? {};
  const asked = fields.filter(field => !Object.hasOwn(presetValues, field.name));
  const provided = fields.filter(field => Object.hasOwn(presetValues, field.name));
  const [values, setValues] = useState(() => asked.length ? seedRunValues(asked) : {});
  const emptyRequiredPreset = provided.find(field => field.required === true
    && (presetValues[field.name] ?? "").trim() === "");
  const problem = fieldsProblem(asked, values) ?? (emptyRequiredPreset ? `${emptyRequiredPreset.name} is required.` : undefined);
  return <div className={`${panel} space-y-3`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{draft.label || "Action"}</h3>
      <ActionLabel action={draft} />
    </div>
    {draft.description && <div className="border-t border-slate-200 pt-3 dark:border-neutral-700">
      <p className={`mb-1.5 text-[11px] font-semibold uppercase tracking-wide ${muted}`}>Description</p>
      <CommentBody text={draft.description} />
    </div>}
    {asked.length > 0 && <div className="border-t border-slate-200 pt-3 dark:border-neutral-700">
      <p className={`mb-2 text-[11px] font-semibold uppercase tracking-wide ${muted}`}>Pipeline inputs</p>
      <ActionFields preview files={resources.client.files(resources.org, resources.project)}
        fields={asked} values={values} setValues={setValues} disabled={false} onUploading={() => {}} />
    </div>}
    {provided.length > 0 && <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-neutral-700">
      <p className={`text-[11px] font-semibold uppercase tracking-wide ${muted}`}>Provided by this action</p>
      {provided.map(field => <div key={field.name} className="rounded-lg border border-slate-200 bg-white/70 px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900/50">
        <p className="text-xs font-medium text-slate-700 dark:text-neutral-200">{field.name}</p>
        <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-slate-600 dark:text-neutral-300">
          {presetValues[field.name] === "" ? "(empty)" : presetValues[field.name]}
        </pre>
      </div>)}
    </div>}
    {draft.confirmation && <div className="rounded-lg border border-amber-400/50 bg-amber-500/10 p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">Confirm before running</p>
      <p className="mt-1 whitespace-pre-wrap break-words text-amber-900 dark:text-amber-100">{draft.confirmation}</p>
    </div>}
    {problem && <p className="text-xs text-amber-600 dark:text-amber-400">{problem}</p>}
    <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-neutral-700">
      <span className={muted}>Preview only. No run will start.</span>
      <button type="button" className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white opacity-80" disabled>
        {form.submit || "Confirm and run"}
      </button>
    </div>
  </div>;
}

export default function ActionEditor(props: ActionEditorProps) {
  const { draft, change, resources, pipelines, entries, render, resolved, conflict, lockedKey, expressionKey } = props;
  const [tab, setTab] = useState("General");
  const [manual, setManual] = useState(Boolean(draft.key && draft.key !== generatedActionKey(draft.label)));
  const [copy, setCopy] = useState("");
  useEffect(() => {
    if (!copy) return;
    const timer = window.setTimeout(() => setCopy(""), 1800);
    return () => window.clearTimeout(timer);
  }, [copy]);
  const [sample, setSample] = useState("");
  const { client, org, project } = resources;
  const form = draft.form ?? blankForm;
  const update = (patch: Partial<ActionForm>) => change({ form: { ...form, ...patch } });
  const display = resolved ?? draft;
  const key = display.key.trim();
  const valid = actionKey.safeParse(key).success && (!expressionKey || !props.unresolved?.includes("key"));
  const selected = props.samples.find(t => t.id === (props.currentTicket || sample));
  const control: ControlRenderer = render ?? ((_port, label, element, _, { wrap, multiline } = {}) => (wrap || multiline)
    ? <div className="min-w-0 space-y-1.5"><span className="block">{label}</span>{wrap ? wrap(element) : element}</div>
    : <label className="block space-y-1.5"><span className="block">{label}</span>{element}</label>);
  const withCopy = (field: ReactNode) => <div className="relative min-w-0 [&_input]:pr-10 [&_.code-highlight]:right-9">
    {field}
    <button type="button" aria-label="Copy key" title={copy || "Copy key"} disabled={!key}
      className={`${small} absolute right-1 top-1 text-slate-500 hover:text-indigo-600 dark:text-neutral-400 dark:hover:text-indigo-300`}
      onClick={async () => {
        try { await navigator.clipboard.writeText(key); setCopy("Copied"); }
        catch { setCopy("Clipboard unavailable"); }
      }}>
      {copy === "Copied" ? <CheckIcon className="size-4 text-emerald-500" /> : <CopyIcon className="size-4" />}
    </button>
  </div>;
  const text = (port: "label" | "key" | "confirmation", title: string, placeholder: string, limit: number) =>
    control(port, title, <input aria-label={title} className={`${inputCls} ${port === "key" ? "font-mono" : ""}`} disabled={port === "key" && lockedKey}
      value={draft[port]} maxLength={limit} placeholder={placeholder} onChange={e => {
        const next = e.target.value;
        if (port === "key") { setManual(!!next); setCopy(""); }
        if (port === "label" && !lockedKey && !manual && !expressionKey) change({ label: next, key: generatedActionKey(next) });
        else change({ [port]: next });
      }} />, false, port === "key" ? { wrap: withCopy } : undefined);
  const dynamicActionInputs = props.onActionInputChange !== undefined;
  function actionInputConfig(field: TriggerField): ActionInputConfig | undefined {
    if (dynamicActionInputs) return props.actionInputs?.[field.name];
    const preset = draft.presetValues;
    return preset !== undefined && Object.hasOwn(preset, field.name)
      ? { mode: "text", value: preset[field.name]! } : undefined;
  }
  function setActionInputMode(field: TriggerField, mode: "ask" | "text" | "expression") {
    const current = actionInputConfig(field);
    if (dynamicActionInputs) {
      props.onActionInputChange!(field.name, mode === "ask" ? undefined
        : { mode, value: current?.value ?? field.default ?? "" });
      return;
    }
    const preset = { ...(draft.presetValues ?? {}) };
    if (mode === "ask") delete preset[field.name];
    else preset[field.name] = current?.value ?? field.default ?? "";
    change({ presetValues: Object.keys(preset).length > 0 ? preset : undefined });
  }
  function setActionInputValue(field: TriggerField, config: ActionInputConfig, value: string) {
    if (dynamicActionInputs) {
      props.onActionInputChange!(field.name, { ...config, value });
      return;
    }
    change({ presetValues: { ...(draft.presetValues ?? {}), [field.name]: value } });
  }
  const message = !valid ? (expressionKey ? "Key resolved at run time" : "Use 1–80 letters, digits, underscores or dashes.")
    : conflict ? "This board already uses this key."
    : props.checking ? "Checking key…" : lockedKey ? "Saved key" : "Key available";
  return <div className="min-w-0 space-y-4 text-sm">
    <div className="flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 dark:bg-neutral-800">
      {["General", "Inputs", "Behavior", "Preview"].map(name => <button key={name} type="button" aria-pressed={tab === name}
        onClick={() => setTab(name)} className={`flex-1 cursor-pointer rounded-md px-2 py-1.5 text-xs font-medium ${tab === name ?
          "bg-white text-indigo-600 shadow-sm dark:bg-neutral-700 dark:text-indigo-300" : "text-slate-500 dark:text-neutral-400"}`}>{name}</button>)}
    </div>
    <div className="flex flex-wrap items-center gap-2"><ActionLabel action={display} />
      <span className={muted}>Button preview</span></div>
    {tab === "General" && <>
      {props.target}
      <div className={paired}>
        {text("label", "Button label", "Start implementation", 100)}
        {text("key", "Stable key", "start-implementation", 80)}
      </div>
      <p role="status" className={`flex items-center gap-1 text-xs ${conflict ? "text-red-600" : message === "Key available" ?
        "text-emerald-600 dark:text-emerald-400" : muted}`}>
        {message === "Key available" && <CheckIcon className="size-4" />}{message}
        {copy && <span className={copy === "Copied" ? "sr-only" : "text-red-500"}>{copy}</span>}
      </p>
      {control("pipelineId", "Pipeline", <Select label="Pipeline" value={draft.pipelineId}
        onChange={pipelineId => change({ pipelineId, inputNodeId: "" })}
        options={[{ value: "", label: "Choose an enabled pipeline" }, ...pipelines.map(p => ({ value: p.id, label: p.name }))]} />, true)}
      {control("inputNode", "Entry point", <Select label="Entry point" value={draft.inputNodeId} disabled={!entries.length}
        onChange={inputNodeId => change({ inputNodeId })}
        options={[{ value: "", label: entries.length || !draft.pipelineId ? "Choose a Pipeline input" : "No Pipeline input found" },
          ...entries.map(n => ({ value: n.id, label: n.label, caption: n.caption }))]} />, true)}
      {control("description", "Description", <MarkdownEditor label="Description" limit={ACTION_DESCRIPTION_LIMIT}
        placeholder="Describe what this action does…" body={draft.description} onChange={description => change({ description })} />, false, { multiline: true })}
      {props.filter && <section aria-label="Where this action appears" className={panel}>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Where this action appears</h3>
        <div className="space-y-3">{props.filter}</div>
      </section>}
      <section aria-label="Action appearance" className={panel}>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Appearance</h3>
        {render && <div className="grid gap-3 sm:grid-cols-2">
          {render("icon", "Icon", <StatusStylePicker only="icon" name={display.icon} color={display.color}
            label="Choose action icon" onChange={change} />, true)}
          {render("color", "Color", <StatusStylePicker only="color" name={display.icon} color={display.color}
            label="Choose action color" onChange={change} />, true)}
        </div>}
        <div className={`grid items-end gap-3 ${render ? "sm:grid-cols-2" : "sm:grid-cols-[auto_1fr_1fr]"}`}>
          {!render && <div className="space-y-1.5">
            <span className="block font-medium">Icon &amp; color</span>
            <StatusStylePicker name={draft.icon} color={draft.color}
              label="Choose action icon and color" onChange={change} />
          </div>}
          <label className="block space-y-1.5">
            <span className="block font-medium">Style</span>
            <Select label="Style" value={form.style} onChange={style => update({ style: style as ActionForm["style"] })}
              options={[{ value: "primary", label: "Primary" }, { value: "secondary", label: "Secondary" }]} />
          </label>
          {control("order", "Order", <input className={inputCls} type="number" min={0} max={9999} value={draft.order}
            onChange={e => change({ order: Number(e.target.value) })} />, false)}
        </div>
      </section>
    </>}
    {tab === "Inputs" && <>
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Pipeline inputs</h3>
        <p className={`mt-1 ${muted}`}>
          These fields come directly from the selected Pipeline input node. To add, rename or change a field,
          edit that node in the target pipeline. Choose <strong>Ask user</strong> to collect a field when the
          action is clicked, or provide a value to pass it automatically.
        </p>
      </div>
      {props.params.length === 0
        ? <p className={muted}>{draft.pipelineId && draft.inputNodeId ? "No inputs are declared. This action starts the pipeline without asking for values." : "Choose a pipeline and entry point in General to see its inputs."}</p>
        : <ul className="overflow-hidden rounded-lg border border-slate-200 dark:border-neutral-700">
          {props.params.map(field => {
            const config = actionInputConfig(field);
            const mode = config?.mode ?? "ask";
            const modes: readonly ("ask" | "text" | "expression")[] = dynamicActionInputs
              ? ["ask", "text", "expression"] : ["ask", "text"];
            return <li key={field.name} className="border-b border-slate-200 px-3 py-2.5 last:border-b-0 dark:border-neutral-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex min-w-0 flex-wrap items-center gap-1.5 font-medium text-slate-800 dark:text-neutral-200">
                  <span className="break-words">{field.name}</span>
                  {field.required === true && <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30">
                    Required
                  </span>}
                  {field.default && field.default !== "" && <span className={`font-normal ${muted}`}>Default: <code className="break-all">{field.default}</code></span>}
                </span>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">
                    {fieldTypeLabel[field.type] ?? field.type}
                  </span>
                  <div role="group" aria-label={`${field.name} input source`}
                    className="flex rounded-md bg-slate-100 p-0.5 dark:bg-neutral-800">
                    {modes.map(option => <button key={option} type="button" aria-pressed={mode === option}
                      onClick={() => setActionInputMode(field, option)}
                      className={`cursor-pointer rounded px-2 py-1 text-[11px] font-medium transition-colors ${
                        mode === option
                          ? "bg-white text-indigo-700 shadow-sm ring-1 ring-indigo-200 dark:bg-neutral-700 dark:text-indigo-300 dark:ring-indigo-500/40"
                          : "text-slate-500 hover:bg-white/60 hover:text-slate-700 dark:text-neutral-400 dark:hover:bg-neutral-700/60 dark:hover:text-neutral-200"}`}>
                      {option === "ask" ? "Ask user" : option === "text" ? "Text" : "Expression"}
                    </button>)}
                  </div>
                </div>
              </div>
              {config !== undefined && <div className="mt-2 min-w-0">
                {props.renderActionInput
                  ? props.renderActionInput(field, config, next => props.onActionInputChange?.(field.name, next))
                  : <textarea aria-label={`${field.name} value`} className={`${textareaCls} min-h-16 resize-y font-mono text-xs`}
                      rows={field.type === "markdown" || field.type === "text" ? 3 : 1} maxLength={8000} value={config.value}
                      placeholder={field.default ?? "Value passed when the action is clicked"}
                      onChange={e => setActionInputValue(field, config, e.target.value)} />}
                {field.required === true && config.value.trim() === "" && <p role="alert" className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                  This required field cannot be preset to an empty value.
                </p>}
                <p className={`mt-1 ${muted}`}>Passed when the action is clicked instead of asking in the ticket dialog.</p>
              </div>}
            </li>;
          })}
        </ul>}
      {props.contextNames.length > 0 && <p className={muted}>
        Filled automatically from the ticket: <code className="break-all">{props.contextNames.join(", ")}</code>
      </p>}
    </>}
    {tab === "Behavior" && <>
      {text("confirmation", "Confirmation message", "Optional message for the confirmation dialog", 500)}
      <label className="block">Run button label<input className={inputCls} maxLength={80} placeholder="Confirm and run" value={form.submit} onChange={e => update({ submit: e.target.value })} /></label>
      {control("repeat", "Repeat policy", <Select label="Repeat policy" value={draft.repeat} onChange={repeat => change({ repeat: repeat as TicketAction["repeat"] })}
        options={[{ value: "always", label: "Unlimited" }, { value: "once", label: "Once per ticket" },
          ...(render ? [{ value: "once-per-creation", label: "Once per action creation" }] : []),
          { value: "until-success", label: "Until success" }]} />, true)}
      {(["lock", "openRun", ...(render ? ["removeOnSuccess" as const] : [])] as const).map(k => {
        const meta = k === "lock"
          ? ["Lock ticket edits during the run", "Pause manual ticket edits until the run finishes."] as const
          : k === "openRun"
            ? ["Open the run after launch", "Go to the run page when the action starts."] as const
            : ["Remove this button after success", "Delete the ticket action once its run succeeds."] as const;
        return <Checkbox key={k} checked={form[k]} onChange={checked => update({ [k]: checked })}
          label={meta[0]} description={meta[1]} />;
      })}
    </>}
    {tab === "Preview" && <>
      {!props.currentTicket && <label className="block">Preview ticket<Select label="Preview ticket" value={sample} onChange={setSample}
        options={[{ value: "", label: "Select a sample ticket" },
          ...props.samples.map(t => ({ value: t.id, label: `#${t.number}`, caption: t.title }))]} /></label>}
      {!render && selected && <p className={muted}>{actionMatches(draft, selected) ? "Column and type match." :
        [draft.statusIds.length && !draft.statusIds.includes(selected.statusId) ? "Column excluded." : "",
          draft.typeIds.length && !draft.typeIds.includes(selected.typeId) ? "Type excluded." : ""].join(" ")}</p>}
      {render && <p className={muted}>{message}
        {copy && <span className={copy === "Copied" ? "sr-only" : "text-red-500"}>{copy}</span>}
      </p>}
      {!!props.unresolved?.length && <p className={muted}>Waiting for run data: {props.unresolved.join(", ")}</p>}
      <Preview key={`${selected?.id ?? "empty"}:${display.pipelineId}:${display.inputNodeId}`}
        draft={display} fields={props.params} resources={resources} />
    </>}
  </div>;
}
