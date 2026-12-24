import MarkdownField from "./MarkdownField.js";
import type { TriggerField } from "@flowistry/core";
import { inputCls, PORT_TYPE_STYLE } from "./ui.js";
import { isProjectImage } from "../projectImage.js";

export function seedRunValues(fields: readonly TriggerField[], initialValues?: Record<string, string>): Record<string, string> {
  if (fields.length > 0) {
    const seeded: Record<string, string> = {};
    for (const field of fields)
      seeded[field.name] = initialValues?.[field.name]
        ?? field.default
        ?? (field.type === "boolean" ? "false" : "");
    return seeded;
  }
  return { text: initialValues?.text ?? "" };
}

/** One control per trigger field type; every value ends up as a string. */
export function FieldInput({ field, value, fileName, uploading, disabled, onChange, onPick }: {
  field: TriggerField; value: string; fileName: string | undefined; uploading: boolean; disabled: boolean;
  onChange: (value: string) => void; onPick: (file: File | undefined) => void;
}) {
  const control = field.type === "text"
    ? <MarkdownField label={field.name} className="mt-1" maxLength={8000} disabled={disabled || uploading}
        value={value} onChange={onChange} />
    : field.type === "boolean"
      ? <span className="mt-1 flex items-center gap-2">
        <input type="checkbox" className="size-4 accent-indigo-600" disabled={disabled || uploading} checked={value === "true"}
          onChange={e => onChange(e.target.checked ? "true" : "false")} />
        <span className="text-sm text-slate-500 dark:text-neutral-400">{value === "true" ? "Yes" : "No"}</span>
      </span>
      : field.type === "image"
        ? <span className="mt-1 flex items-center gap-2">
          <input type="file" accept="image/*" disabled={disabled || uploading}
            className="min-w-0 flex-1 text-xs text-slate-600 file:mr-2 file:cursor-pointer file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-xs dark:text-neutral-300 dark:file:bg-neutral-800"
            onChange={e => onPick(e.target.files?.[0])} />
          {isProjectImage(value) && <img src={value} alt={fileName ?? field.name}
            className="size-10 shrink-0 rounded border border-slate-200 object-cover dark:border-neutral-700" />}
        </span>
        : <input className={`${inputCls} mt-1`} disabled={disabled || uploading}
            type={field.type === "number" ? "number" : "date"}
            {...(field.type === "number" && { step: "any" })}
            value={value} onChange={e => onChange(e.target.value)} />;
  const Container = field.type === "text" ? "div" : "label";
  return <Container className="block text-sm">
    <span className="flex items-center gap-2">
      <span className="font-mono">{field.name}</span>
      <span className={`rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide dark:bg-neutral-800 ${PORT_TYPE_STYLE[field.type].label}`}>
        {field.type}</span>
      {uploading && <span className="text-xs text-slate-400 dark:text-neutral-500">Uploading…</span>}
      {field.type === "image" && value !== "" && !uploading && <button type="button"
        className="ml-auto cursor-pointer text-xs text-slate-400 transition-colors hover:text-red-600 dark:text-neutral-500"
        onClick={() => onChange("")}>Remove</button>}
    </span>
    {control}
  </Container>;
}
