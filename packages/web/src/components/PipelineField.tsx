import MarkdownEditor from "./MarkdownEditor.js";
import Checkbox from "./Checkbox.js";
import FileDropzone from "./FileDropzone.js";
import type { TriggerField } from "@flowistry/core";
import { inputCls, PORT_TYPE_STYLE, textareaCls } from "./ui.js";
import { isProjectImage } from "../projectImage.js";
import { ZoomableImage } from "./ImageLightbox.js";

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
  const control = field.type === "markdown"
    ? <div className="mt-1"><MarkdownEditor label={field.name} limit={8000} busy={disabled || uploading}
        body={value} onChange={onChange} /></div>
    : field.type === "text"
      ? <textarea className={`${textareaCls} mt-1 min-h-24 resize-y`} rows={3} maxLength={8000} disabled={disabled || uploading}
          placeholder="Enter text…" value={value} onChange={e => onChange(e.target.value)} />
      : field.type === "boolean"
        ? <div className="mt-1">
          <Checkbox checked={value === "true"} disabled={disabled || uploading}
            onChange={checked => onChange(checked ? "true" : "false")}
            label={value === "true" ? "Yes" : "No"} className="w-fit min-w-24" />
        </div>
        : field.type === "image"
          ? <div className="mt-1 space-y-2">
            {isProjectImage(value) && <ZoomableImage src={value} alt={fileName ?? field.name}
              imgClassName="max-h-40 w-auto max-w-full object-contain" />}
            <FileDropzone label={`Upload image for ${field.name}`}
              prompt="Drop an image here or click to browse"
              activePrompt="Drop image to upload" hint="PNG, JPG, GIF or WebP, up to 8 MiB"
              accept="image/*" maxSize={8 * 1024 * 1024}
              disabled={disabled} busy={uploading}
              fileName={!uploading && value !== "" ? fileName ?? "Current image" : undefined}
              thumbnail={!uploading && isProjectImage(value)
                ? <img src={value} alt="" className="size-full object-cover" /> : undefined}
              onFile={file => onPick(file)}
              onClear={value !== "" && !uploading ? () => onChange("") : undefined}
              clearLabel={`Remove image from ${field.name}`} />
          </div>
          : <input className={`${inputCls} mt-1`} disabled={disabled || uploading}
              type={field.type === "number" ? "number" : "date"}
              {...(field.type === "number" && { step: "any" })}
              value={value} onChange={e => onChange(e.target.value)} />;
  const Container = field.type === "markdown" || field.type === "boolean" || field.type === "image" ? "div" : "label";
  return <Container className="block text-sm">
    <span className="flex flex-wrap items-center gap-2">
      <span className="font-mono">{field.name}</span>
      <span className={`rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide dark:bg-neutral-800 ${PORT_TYPE_STYLE[field.type].label}`}>
        {field.type}</span>
      {field.required === true && <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30">
        Required
      </span>}
      {uploading && <span className="text-xs text-slate-400 dark:text-neutral-500">Uploading…</span>}
    </span>
    {control}
  </Container>;
}
