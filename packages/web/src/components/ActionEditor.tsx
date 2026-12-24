import MarkdownEditor from "./MarkdownEditor.js";
import CommentBody from "./CommentBody.js";
import { Select } from "./Select.js";
import Checkbox from "./Checkbox.js";
import { useEffect, useState, type ReactNode } from "react";
import {
  ACTION_DESCRIPTION_LIMIT, actionFormSchema, actionKey, actionMatches, generatedActionKey,
  ticketStatusIcons, ticketStatusColors, type ActionForm, type TicketAction, type TriggerField,
  type Ticket, type PipelineSummary,
} from "@flowistry/core";
import { ActionLabel } from "./TicketActions.js";
import { ActionFields, fieldsProblem, type ActionResources } from "./ActionForm.js";
import { seedRunValues } from "./PipelineField.js";
import { StatusIcon, SWATCH_BG } from "./StatusIcon.js";
import { CheckIcon, CopyIcon } from "./icons.js";
import { inputCls } from "./ui.js";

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
}

function Preview({ draft, fields, resources }: {
  draft: TicketAction; fields: TriggerField[]; resources: ActionResources;
}) {
  const form = draft.form ?? blankForm;
  const [values, setValues] = useState(() => fields.length ? seedRunValues(fields) : {});
  const problem = fieldsProblem(fields, values);
  return <div className={`${panel} space-y-3`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">{draft.label || "Action"}</h3>
      <ActionLabel action={draft} />
    </div>
    {draft.description && <div className="border-t border-slate-200 pt-3 dark:border-neutral-700">
      <p className={`mb-1.5 text-[11px] font-semibold uppercase tracking-wide ${muted}`}>Description</p>
      <CommentBody text={draft.description} />
    </div>}
    {fields.length > 0 && <div className="border-t border-slate-200 pt-3 dark:border-neutral-700">
      <p className={`mb-2 text-[11px] font-semibold uppercase tracking-wide ${muted}`}>Pipeline inputs</p>
      <ActionFields preview files={resources.client.files(resources.org, resources.project)}
        fields={fields} values={values} setValues={setValues} disabled={false} onUploading={() => {}} />
    </div>}
    {draft.confirmation && <div className="rounded-lg border border-amber-400/50 bg-amber-500/10 p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">Confirm before running</p>
      <p className="mt-1 whitespace-pre-wrap break-words text-amber-900 dark:text-amber-100">{draft.confirmation}</p>
    </div>}
    {problem && <p className="text-xs text-amber-600 dark:text-amber-400">{problem}</p>}
    <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-neutral-700">
      <span className={muted}>Preview only · no run will start</span>
      <button type="button" className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white opacity-80" disabled>
        {form.submit || (draft.confirmation ? "Confirm and run" : "Run")}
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
  const control: ControlRenderer = render ?? ((port, label, element, _, { wrap, multiline } = {}) => (wrap || multiline || ["icon", "color"].includes(port))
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
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Appearance</h3>
          <p className={`mt-0.5 ${muted}`}>Button icon, color, emphasis and order.</p>
        </div>
        {control("icon", "Icon", <div className="flex flex-wrap gap-1">{ticketStatusIcons.map(icon =>
          <button key={icon} type="button" aria-pressed={draft.icon === icon} className={`${small} aria-pressed:bg-indigo-500/15 aria-pressed:ring-1 aria-pressed:ring-indigo-500`}
            aria-label={icon} title={icon} onClick={() => change({ icon })}><StatusIcon name={icon} color={draft.color} /></button>)}
        </div>, true)}
        {control("color", "Color", <div className="flex flex-wrap gap-2">{ticketStatusColors.map(color =>
          <button key={color} title={color} aria-label={color} aria-pressed={draft.color === color} type="button"
            className={`grid size-6 cursor-pointer place-items-center rounded-full text-white ${SWATCH_BG[color]}`}
            onClick={() => change({ color })}>{draft.color === color && <CheckIcon className="size-4" />}</button>)}</div>, true)}
        <div className="grid gap-3 sm:grid-cols-2">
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
          edit that node in the target pipeline.
        </p>
      </div>
      {props.params.length === 0
        ? <p className={muted}>{draft.pipelineId && draft.inputNodeId ? "No inputs are declared. This action starts the pipeline without asking for values." : "Choose a pipeline and entry point in General to see its inputs."}</p>
        : <ul className="overflow-hidden rounded-lg border border-slate-200 dark:border-neutral-700">
          {props.params.map(field => <li key={field.name} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5 last:border-b-0 dark:border-neutral-700">
            <span className="min-w-0 break-words font-medium text-slate-800 dark:text-neutral-200">
              {field.name}
              {field.default && field.default !== "" && <span className={`ml-2 font-normal ${muted}`}>Default: <code className="break-all">{field.default}</code></span>}
            </span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">
              {fieldTypeLabel[field.type] ?? field.type}
            </span>
          </li>)}
        </ul>}
      {props.contextNames.length > 0 && <p className={muted}>
        Filled automatically from the ticket: <code className="break-all">{props.contextNames.join(", ")}</code>
      </p>}
    </>}
    {tab === "Behavior" && <>
      {text("confirmation", "Confirmation message", "Leave blank to skip confirmation", 500)}
      <label className="block">Run button label<input className={inputCls} maxLength={80} placeholder="Run" value={form.submit} onChange={e => update({ submit: e.target.value })} /></label>
      {control("repeat", "Repeat policy", <Select label="Repeat policy" value={draft.repeat} onChange={repeat => change({ repeat: repeat as TicketAction["repeat"] })}
        options={[{ value: "always", label: "Unlimited" }, { value: "once", label: "Once per ticket" },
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
      {!!props.unresolved?.length && <p className={muted}>Waiting for run data · {props.unresolved.join(", ")}</p>}
      <Preview key={`${selected?.id ?? "empty"}:${display.pipelineId}:${display.inputNodeId}`}
        draft={display} fields={props.params} resources={resources} />
    </>}
  </div>;
}
