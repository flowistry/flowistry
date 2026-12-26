import { useState } from "react";
import type { FlowistryClient, TriggerField } from "@flowistry/core";
import { isProjectImage, uploadProjectImage, type ProjectFiles } from "../projectImage.js";
import Alert from "./Alert.js";
import Checkbox from "./Checkbox.js";
import FileDropzone from "./FileDropzone.js";
import { ZoomableImage } from "./ImageLightbox.js";
import MarkdownEditor from "./MarkdownEditor.js";
import { apiErrorMessage, inputCls, textareaCls } from "./ui.js";

export type ActionResources = {
  client: FlowistryClient; org: string; project: string;
};
type Values = Record<string, string>;

const TYPE_LABEL: Record<TriggerField["type"], string> = {
  text: "Text", markdown: "Text (markdown)", number: "Number", boolean: "Yes / No", image: "Image", date: "Date",
};

export function submittedValues(fields: readonly TriggerField[], values: Values) {
  return Object.fromEntries(fields.map(field => [field.name, values[field.name] ?? field.default ?? ""]));
}

export function fieldsProblem(fields: readonly TriggerField[], values: Values): string | undefined {
  for (const field of fields) {
    const value = values[field.name] ?? field.default ?? "";
    if (value.length > 8000) return `${field.name} is too long.`;
    if (value.trim() === "") {
      if (field.required === true) return `${field.name} is required.`;
      continue;
    }
    if (field.type === "number" && !Number.isFinite(Number(value))) return `Enter a number for ${field.name}.`;
    if (field.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return `Enter a date for ${field.name}.`;
    if (field.type === "boolean" && value !== "true" && value !== "false") return `Choose yes or no for ${field.name}.`;
  }
}

/**
 * Renders the target Pipeline input fields directly. Actions cannot add their own fields or
 * change their controls; only the Pipeline input node owns input names, types and defaults.
 */
export function ActionFields({ fields, values, setValues, files, disabled, onUploading, preview }: {
  fields: readonly TriggerField[];
  values: Values;
  setValues: (values: Values) => void;
  files: ProjectFiles;
  disabled: boolean;
  onUploading: (busy: boolean) => void;
  preview?: boolean;
}) {
  const [uploading, setUploading] = useState("");
  const [uploadingName, setUploadingName] = useState("");
  const [uploadedMeta, setUploadedMeta] = useState<Record<string, { name: string; size: number }>>({});
  const [error, setError] = useState("");
  const update = (name: string, value: string) => setValues({ ...values, [name]: value });

  async function pick(field: TriggerField, file: File | undefined) {
    if (!file) return;
    if (preview) { update(field.name, file.name); return; }
    setUploading(field.name); setUploadingName(file.name); onUploading(true); setError("");
    try {
      const uploaded = await uploadProjectImage(files, file);
      setUploadedMeta(prev => ({ ...prev, [field.name]: { name: uploaded.name, size: uploaded.size } }));
      update(field.name, uploaded.url);
    }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setUploading(""); setUploadingName(""); onUploading(false); }
  }

  return <div className="space-y-4 text-sm">
    {fields.map((field) => {
      const value = values[field.name] ?? field.default ?? "";
      const label = field.name;
      const busy = disabled || uploading === field.name;
      return <div key={field.name} className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <label htmlFor={`action-field-${field.name}`} className="break-words text-sm font-medium text-slate-900 dark:text-neutral-100">
              {label}
            </label>
            {field.required === true && <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30">
              Required
            </span>}
          </div>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">
            {TYPE_LABEL[field.type] ?? field.type}
          </span>
        </div>
        {field.type === "markdown" ? <div className="min-w-0">
          <MarkdownEditor label={label} limit={8000} body={value} busy={busy} onChange={next => update(field.name, next)} />
        </div>
          : field.type === "text" ? <textarea id={`action-field-${field.name}`} aria-label={label}
          className={`${textareaCls} min-h-24 resize-y`} rows={3} maxLength={8000} disabled={busy}
          placeholder={`Enter ${label.toLowerCase()}…`} value={value} onChange={e => update(field.name, e.target.value)} />
          : field.type === "boolean" ? <Checkbox id={`action-field-${field.name}`} checked={value === "true"} disabled={busy}
            onChange={checked => update(field.name, checked ? "true" : "false")}
            label={value === "true" ? "Yes" : "No"} className="w-fit min-w-24" />
          : field.type === "image" ? <div className="space-y-2">
            {isProjectImage(value) && <ZoomableImage src={value} alt={label}
              imgClassName="max-h-40 w-auto max-w-full object-contain" />}
            <FileDropzone id={`action-field-${field.name}`} label={label}
              prompt="Drop an image here or click to browse"
              activePrompt="Drop image to upload" hint="PNG, JPG, GIF or WebP, up to 8 MiB"
              accept="image/*" maxSize={8 * 1024 * 1024}
              disabled={disabled} busy={uploading === field.name}
              fileName={uploading === field.name ? uploadingName || undefined
                : value === "" ? undefined
                  : preview && !isProjectImage(value) ? value
                    : uploadedMeta[field.name]?.name ?? "Current image"}
              fileSize={uploading !== field.name && value !== "" && !preview ? uploadedMeta[field.name]?.size : undefined}
              thumbnail={uploading !== field.name && isProjectImage(value)
                ? <img src={value} alt="" className="size-full object-cover" /> : undefined}
              onFile={file => void pick(field, file)}
              onClear={value !== "" && uploading !== field.name ? () => update(field.name, "") : undefined}
              clearLabel={`Remove ${label}`} />
          </div>
          : <input id={`action-field-${field.name}`} aria-label={label} className={inputCls} disabled={busy}
            type={field.type === "number" ? "number" : "date"}
            {...(field.type === "number" && { step: "any" })}
            value={value} onChange={e => update(field.name, e.target.value)} />}
        {uploading === field.name && <p className="text-xs text-slate-500 dark:text-neutral-400">Uploading…</p>}
      </div>;
    })}
    {error && <Alert variant="error">{error}</Alert>}
  </div>;
}
