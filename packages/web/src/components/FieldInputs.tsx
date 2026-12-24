import MarkdownField from "./MarkdownField.js";
import { createContext, useContext, type ReactNode } from "react";
import { grants, validFieldValue, type AuthContext, type FieldDefinition, type FieldValues, type FlowistryClient, type TicketArtifact } from "@flowistry/core";
import { useResource } from "../useResource.js";
import { inputCls, textareaCls } from "./ui.js";

type Reference = { id: string; name: string };
export const FieldReferences = createContext<{ user?: Reference[] | undefined; repository?: Reference[] | undefined }>({});

export function ReferenceProvider({ client, ctx, org, project, children }: {
  client: FlowistryClient; ctx: AuthContext; org: string; project: string; children: ReactNode;
}) {
  const users = useResource(async () => grants(ctx.permissions, "user:read") ? (await client.listUsers()).items : [], [client, ctx]);
  const repositories = useResource(async () => grants(ctx.permissions, "repo:read") ? client.repositories(org, project).list() : [],
    [client, ctx, org, project]);
  return <FieldReferences.Provider value={{ user: users.data, repository: repositories.data }}>{children}</FieldReferences.Provider>;
}

export type Draft = Record<string, string>;

export function displayValue(value: unknown, json = false) {
  if (value == null) return "";
  if (json || typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value);
}

export function parseDraft(fields: FieldDefinition[], draft: Draft): FieldValues {
  const values: FieldValues = {};
  for (const f of fields) {
    if (!Object.hasOwn(draft, f.key)) continue;
    const raw = draft[f.key]!;
    let value;
    try {
      value = raw === "" ? null : f.type === "number" ? Number(raw) :
        ["boolean", "multi", "json", "artifacts"].includes(f.type) ? JSON.parse(raw) : raw;
    } catch { throw new Error(`${f.label} needs valid JSON.`); }
    if (!validFieldValue(f, value)) throw new Error(`Enter a valid ${f.type} value for ${f.label}.`);
    values[f.key] = value;
  }
  return values;
}

export function FieldInput({ field: f, value, change, artifacts = [], label, inline }: {
  field: FieldDefinition; value: string; change: (raw: string) => void; artifacts?: TicketArtifact[]; label?: string;
  inline?: boolean;
}) {
  const multiple = f.type === "multi" || f.type === "artifacts";
  const refs = useContext(FieldReferences);
  const choices = f.type === "user" || f.type === "repository" ? refs[f.type] : undefined;
  const options = f.type === "boolean" ? [["true", "Yes"], ["false", "No"]]
    : choices?.length ? choices.map(item => [item.id, item.name])
    : ["enum", "multi"].includes(f.type) ? f.options.map(v => [v, v])
    : ["artifact", "artifacts"].includes(f.type) ? artifacts.map(a => [a.id, `${a.key} · v${a.version} · ${a.name}`]) : undefined;
  const hints: Record<string, string> = { repository: "Repository UUID", ticket: "#42 or UUID", user: "User UUID", branch: "feature/login",
    url: "https://", markdown: "Write Markdown…", json: '{"key": "value"}' };
  const type = f.type === "datetime" ? "datetime-local" : ["url", "date", "number"].includes(f.type) ? f.type : "text";
  const selected: string[] = multiple && value ? JSON.parse(value) : [];
  const title = label ?? f.label;
  return <div className="space-y-1.5 text-sm">
    {!inline && <span className="block font-medium">{title}{!label && f.required && " *"}</span>}
    {options && multiple ? <div role="group" aria-label={title} className="flex max-h-36 flex-wrap gap-2 overflow-y-auto">
      {options.map(([id, name]) => <label key={id} className="flex items-center gap-2 rounded-md border border-slate-200 px-2 py-1.5 dark:border-neutral-700">
        <input type="checkbox" checked={selected.includes(id!)} onChange={e =>
          change(JSON.stringify(e.target.checked ? [...selected, id] : selected.filter(k => k !== id)))} />{name}</label>)}
      {!options.length && <span className="text-xs text-slate-500 dark:text-neutral-400">No choices yet.</span>}
    </div> : options ? <select aria-label={title} className={inputCls} value={value} onChange={e => change(e.target.value)}>
      <option value="">Not set</option>
      {value && !options.some(([id]) => id === value) && <option value={value}>{value}</option>}
      {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select> : f.type === "markdown" ? <MarkdownField label={title} value={value} onChange={change} />
      : f.type === "json"
      ? <textarea aria-label={title} className={`${textareaCls} h-32 font-mono text-xs`} placeholder={hints[f.type]}
          value={value} onChange={e => change(e.target.value)} />
      : <input aria-label={title} className={inputCls} type={type} step="any" placeholder={hints[f.type]} value={value}
          onChange={e => change(e.target.value)} />}
    {!label && !inline && <p className="text-xs text-slate-500 dark:text-neutral-400">{f.description && `${f.description} · `}<code>{f.key}</code></p>}
  </div>;
}

export function FieldInputs({ fields, draft, change, values, artifacts = [] }: {
  fields: FieldDefinition[]; draft: Draft; change: (draft: Draft) => void; values?: FieldValues; artifacts?: TicketArtifact[];
}) {
  return fields.map(f => <FieldInput key={f.key} field={f} artifacts={artifacts}
    value={draft[f.key] ?? displayValue(values ? values[f.key] : f.defaultValue, f.type === "json")}
    change={raw => change({ ...draft, [f.key]: raw })} />);
}
