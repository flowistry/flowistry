import MarkdownEditor from "./MarkdownEditor.js";
import FieldGroupAccordion from "./FieldGroupAccordion.js";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { DEFAULT_FIELD_GROUP, grants, validFieldValue, type AuthContext, type FieldDefinition, type FieldGroupDefinition,
  type FieldValues, type FlowistryClient, type TicketArtifact } from "@flowistry/core";
import { useResource } from "../useResource.js";
import { isProjectImage, uploadProjectImage, type ProjectFiles } from "../projectImage.js";
import { ZoomableImage } from "./ImageLightbox.js";
import DatePicker from "./DatePicker.js";
import Checkbox from "./Checkbox.js";
import FileDropzone from "./FileDropzone.js";
import { Select, type SelectOption } from "./Select.js";
import type { DraftImages } from "./useDescriptionImages.js";
import { XIcon } from "./icons.js";
import { apiErrorMessage, inputCls, textareaCls } from "./ui.js";

type Reference = { id: string; name: string };
export const FieldReferences = createContext<{
  user?: Reference[] | undefined; repository?: Reference[] | undefined; files?: ProjectFiles | undefined;
}>({});

export function ReferenceProvider({ client, ctx, org, project, children }: {
  client: FlowistryClient; ctx: AuthContext; org: string; project: string; children: ReactNode;
}) {
  const users = useResource(async () => grants(ctx.permissions, "user:read") ? (await client.listUsers()).items : [], [client, ctx]);
  const repositories = useResource(async () => grants(ctx.permissions, "repo:read") ? client.repositories(org, project).list() : [],
    [client, ctx, org, project]);
  const files = useMemo(() => client.files(org, project), [client, org, project]);
  return <FieldReferences.Provider value={{ user: users.data, repository: repositories.data, files }}>{children}</FieldReferences.Provider>;
}

export type Draft = Record<string, string>;

export function displayValue(value: unknown, json = false) {
  if (value == null) return "";
  if (json || typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value);
}

/** The draft text for one field -> typed value, without validating it. */
export function parseFieldDraftRaw(field: FieldDefinition, raw: string): unknown {
  if (raw === "") return null;
  if (field.type === "number") return Number(raw);
  if (["boolean", "multi", "json", "artifacts"].includes(field.type)) return JSON.parse(raw);
  return raw;
}

export function draftFieldProblem(field: FieldDefinition, raw: string): string | undefined {
  if (raw === "") return undefined;
  let value: unknown;
  try { value = parseFieldDraftRaw(field, raw); }
  catch { return `${field.label} needs valid JSON.`; }
  return validFieldValue(field, value) ? undefined : `Enter a valid ${field.type} value for ${field.label}.`;
}

export function parseDraft(fields: FieldDefinition[], draft: Draft): FieldValues {
  const values: FieldValues = {};
  for (const f of fields) {
    if (!Object.hasOwn(draft, f.key)) continue;
    const raw = draft[f.key]!;
    let value: unknown;
    try { value = parseFieldDraftRaw(f, raw); }
    catch { throw new Error(`${f.label} needs valid JSON.`); }
    if (!validFieldValue(f, value)) throw new Error(`Enter a valid ${f.type} value for ${f.label}.`);
    values[f.key] = value as FieldValues[string];
  }
  return values;
}

function parseSelection(value: string): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch { return []; }
}

function fieldOptions(field: FieldDefinition, refs: { user?: Reference[] | undefined; repository?: Reference[] | undefined }, artifacts: TicketArtifact[]): [string, string][] | undefined {
  if (field.type === "user" || field.type === "repository") {
    const choices = refs[field.type];
    return choices?.map(item => [item.id, item.name]);
  }
  if (field.type === "enum" || field.type === "multi") return field.options.map(value => [value, value]);
  if (field.type === "artifact" || field.type === "artifacts")
    return artifacts.map(item => [item.id, `${item.key} v${item.version} — ${item.name}`]);
  return undefined;
}

export function FieldInput({ field: f, value, change, artifacts = [], label, inline, images }: {
  field: FieldDefinition; value: string; change: (raw: string) => void; artifacts?: TicketArtifact[]; label?: string;
  inline?: boolean; images?: DraftImages | undefined;
}) {
  const [touched, setTouched] = useState(false);
  const [choiceQuery, setChoiceQuery] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const [imageName, setImageName] = useState("");
  const [imageMeta, setImageMeta] = useState<{ url: string; name: string; size: number } | null>(null);
  const [imageError, setImageError] = useState("");
  const multiple = f.type === "multi" || f.type === "artifacts";
  const refs = useContext(FieldReferences);
  const choices = fieldOptions(f, refs, artifacts);
  const optionsAreList = choices !== undefined && multiple;
  const optionsAreSingle = choices !== undefined && !multiple;
  const selected = optionsAreList ? parseSelection(value) : [];
  const title = label ?? f.label;
  const problem = draftFieldProblem(f, value) ?? (f.required && value === "" && touched ? `${f.label} is required.` : undefined);
  const update = (next: string) => { setTouched(true); change(next); };
  function pickImage(file: File | undefined) {
    if (file === undefined) return;
    if (images !== undefined) {
      setImageError("");
      try {
        const staged = images.stage(file);
        setImageMeta({ url: staged, name: file.name, size: file.size });
        update(staged);
      } catch (err) { setImageError(err instanceof Error ? err.message : "Unable to add image."); }
      return;
    }
    const target = refs.files;
    if (target === undefined) { setImageError("Image uploads are unavailable here."); return; }
    void uploadImageNow(target, file);
  }
  async function uploadImageNow(target: ProjectFiles, file: File) {
    setImageName(file.name);
    setImageBusy(true); setImageError("");
    try {
      const uploaded = await uploadProjectImage(target, file);
      setImageMeta({ url: uploaded.url, name: uploaded.name, size: uploaded.size });
      update(uploaded.url);
    }
    catch (err) { setImageError(apiErrorMessage(err)); }
    finally { setImageBusy(false); setImageName(""); }
  }
  const clear = value !== "" ? <button type="button" aria-label={`Clear ${title}`} title="Clear"
    className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 dark:text-neutral-500 dark:hover:bg-white/10 dark:hover:text-neutral-200"
    onClick={() => update("")}><XIcon aria-hidden="true" className="size-3.5" /></button> : null;

  const singleOptions: SelectOption[] = [{ value: "", label: "Not set" }];
  if (optionsAreSingle && choices) {
    for (const [id, name] of choices) singleOptions.push({ value: id, label: name });
    if (value !== "" && !choices.some(([id]) => id === value)) singleOptions.push({ value, label: value });
  }
  const needle = choiceQuery.trim().toLowerCase();
  const visibleChoices = (choices ?? []).filter(([id, name]) =>
    !needle || name.toLowerCase().includes(needle) || id.toLowerCase().includes(needle));

  let control: ReactNode;
  if (optionsAreList) {
    control = <div className="space-y-1.5">
      {choices && choices.length > 6 && <div className="flex items-center gap-2">
        <input aria-label={`Search ${title}`} className={`${inputCls} h-8`} placeholder="Search choices…"
          value={choiceQuery} onChange={e => setChoiceQuery(e.target.value)} />
        {choiceQuery !== "" && <button type="button" className="shrink-0 text-xs font-medium text-slate-500 hover:text-indigo-600 dark:text-neutral-400 dark:hover:text-indigo-300"
          onClick={() => setChoiceQuery("")}>Reset</button>}
      </div>}
      <div role="group" aria-label={title} className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
        {visibleChoices.map(([id, name]) => {
          const checked = selected.includes(id);
          return <Checkbox key={id} checked={checked} label={name} className="px-2.5 py-2"
            onChange={nextChecked => {
              const next = nextChecked ? [...new Set([...selected, id])] : selected.filter(key => key !== id);
              update(JSON.stringify(next));
            }} />;
        })}
        {!visibleChoices.length && <span className="text-xs text-slate-500 dark:text-neutral-400">
          {choices?.length ? "No matching choices." : "No choices yet."}</span>}
      </div>
      {choices && choices.length > 0 && <div className="flex flex-wrap items-center gap-3 text-xs">
        <button type="button" className="cursor-pointer font-medium text-indigo-600 hover:underline dark:text-indigo-300"
          onClick={() => update(JSON.stringify([...new Set([...selected, ...visibleChoices.map(([id]) => id)])]))}>
          {needle ? "Select all shown" : "Select all"}</button>
        {selected.length > 0 && <button type="button" className="cursor-pointer font-medium text-slate-500 hover:text-indigo-600 dark:text-neutral-400 dark:hover:text-indigo-300"
          onClick={() => update("")}>Clear selection</button>}
      </div>}
    </div>;
  } else if (optionsAreSingle && choices) {
    control = <Select value={value} options={singleOptions} onChange={update} label={title} placeholder="Not set" />;
  } else if (f.type === "date" || f.type === "datetime") {
    control = <div className="relative">
      <DatePicker kind={f.type} value={value} onChange={update} ariaLabel={title} className={clear ? "pr-9" : ""} />
      {clear && <span className="absolute inset-y-0 right-1.5 flex items-center">{clear}</span>}
    </div>;
  } else if (f.type === "image") {
    const hasImage = value !== "";
    const selectedMeta = imageMeta?.url === value ? imageMeta : null;
    const previewSrc = hasImage ? images?.resolve(value) ?? value : "";
    control = <div className="space-y-2">
      {isProjectImage(value) && <ZoomableImage src={previewSrc} alt={title}
        imgClassName="max-h-[30rem] w-auto max-w-full object-contain" />}
      <FileDropzone label={`Upload image for ${title}`}
        prompt="Drop an image here or click to browse"
        activePrompt="Drop image to upload" hint="PNG, JPG, GIF or WebP, up to 8 MiB"
        accept="image/*" maxSize={8 * 1024 * 1024}
        disabled={imageBusy} busy={imageBusy}
        fileName={imageBusy ? imageName || undefined : hasImage ? selectedMeta?.name ?? "Current image" : undefined}
        fileSize={!imageBusy && hasImage ? selectedMeta?.size : undefined}
        thumbnail={!imageBusy && isProjectImage(value)
          ? <img src={previewSrc} alt="" className="size-full object-cover" /> : undefined}
        onFile={file => pickImage(file)}
        onClear={hasImage && !imageBusy ? () => { setImageMeta(null); update(""); } : undefined}
        clearLabel={`Clear ${title}`} />
      {imageError !== "" && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{imageError}</p>}
    </div>;
  } else if (f.type === "boolean") {
    control = <div className="flex items-center gap-2">
      <Checkbox checked={value === "true"} label={value === "true" ? "Yes" : value === "false" ? "No" : "Not set"}
        onChange={checked => update(checked ? "true" : "false")} className="min-w-28" />
      {clear}
    </div>;
  } else if (f.type === "markdown") {
    control = <div className="space-y-1">
      <MarkdownEditor label={title} body={value} onChange={update} />
      {clear && <div className="flex justify-end">{clear}</div>}
    </div>;
  } else if (f.type === "json") {
    control = <div className="relative">
      <textarea aria-label={title} className={`${textareaCls} h-32 pr-9 font-mono text-xs`} placeholder='{"key": "value"}'
        value={value} onChange={e => update(e.target.value)} />
      {clear && <span className="absolute right-1.5 top-1.5 flex items-center">{clear}</span>}
    </div>;
  } else {
    const hints: Record<string, string> = { repository: "Repository UUID", ticket: "#42 or UUID", user: "User UUID", branch: "feature/login",
      url: "https://", markdown: "Write Markdown…", json: '{"key": "value"}' };
    const type = f.type === "url" || f.type === "number" ? f.type : "text";
    control = <div className="relative">
      <input aria-label={title} className={`${inputCls} ${clear ? "pr-9" : ""}`} type={type}
        {...(f.type === "number" && { step: "any" })} placeholder={hints[f.type]} value={value}
        onChange={e => update(e.target.value)} />
      {clear && <span className="absolute inset-y-0 right-1.5 flex items-center">{clear}</span>}
    </div>;
  }

  return <div className={`space-y-1.5 text-sm ${inline ? "min-w-0" : ""}`}>
    {!inline && <span className="block font-medium">{title}{!label && f.required && " *"}</span>}
    {control}
    {problem !== undefined && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{problem}</p>}
    {!label && !inline && <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 dark:text-neutral-400">
      {f.description && <span>{f.description}</span>}<code>{f.key}</code></p>}
  </div>;
}

export function FieldInputs({ fields, draft, change, values, artifacts = [], groups = [], images }: {
  fields: FieldDefinition[]; draft: Draft; change: (draft: Draft) => void; values?: FieldValues; artifacts?: TicketArtifact[];
  groups?: FieldGroupDefinition[]; images?: DraftImages | undefined;
}) {
  const [expandedOverrides, setExpandedOverrides] = useState<Record<string, boolean>>({});
  if (fields.length === 0) return null;
  const groupName = (field: FieldDefinition) => field.group.trim() || DEFAULT_FIELD_GROUP;
  const names: string[] = [];
  for (const group of groups) if (!names.includes(group.name)) names.push(group.name);
  for (const field of fields) {
    const name = groupName(field);
    if (!names.includes(name)) names.push(name);
  }
  const ordered = names
    .map(name => ({ name, meta: groups.find(group => group.name === name), fields: fields.filter(field => groupName(field) === name) }))
    .filter(entry => entry.fields.length > 0);
  return <div className="space-y-3">
    {ordered.map(({ name, meta, fields: groupFields }) => {
      const group = meta ?? { name, description: "", icon: "clipboard-check" as const, color: "slate" as const, sidebar: false, collapsed: false };
      const expanded = expandedOverrides[name] ?? !group.collapsed;
      return <FieldGroupAccordion key={name} group={group} expanded={expanded}
        onToggle={() => setExpandedOverrides(current => ({ ...current, [name]: !expanded }))}
        countLabel={`${groupFields.length} field${groupFields.length === 1 ? "" : "s"}`}
        ariaLabel={`Fields in ${name}`} bodyClassName="pt-2 pb-3">
        <div className="space-y-3">
          {groupFields.map(f => <FieldInput key={f.key} field={f} artifacts={artifacts} images={images}
            value={draft[f.key] ?? displayValue(values ? values[f.key] : f.defaultValue, f.type === "json")}
            change={raw => change({ ...draft, [f.key]: raw })} />)}
        </div>
      </FieldGroupAccordion>;
    })}
  </div>;
}
