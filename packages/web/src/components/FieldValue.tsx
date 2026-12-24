import { useContext } from "react";
import type { FieldDefinition, TicketArtifact } from "@flowistry/core";
import { isProjectImage } from "../projectImage.js";
import { displayValue, FieldReferences } from "./FieldInputs.js";
import { ZoomableImage } from "./ImageLightbox.js";
import CommentBody from "./CommentBody.js";

const badge = "inline-flex max-w-full items-center rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200";

function prettyDate(type: FieldDefinition["type"], value: unknown) {
  const text = String(value);
  const parsed = new Date(type === "date" ? `${text}T00:00:00` : text);
  if (Number.isNaN(parsed.getTime())) return text;
  return type === "date" ? parsed.toLocaleDateString() : parsed.toLocaleString();
}

/** One consistent value renderer for board cards and ticket details. */
export function FieldValue({ field, value, artifacts = [], compact = false }: {
  field: FieldDefinition; value: unknown; artifacts?: TicketArtifact[]; compact?: boolean;
}) {
  const refs = useContext(FieldReferences);
  if (value == null || value === "" || (Array.isArray(value) && value.length === 0))
    return <span className="text-slate-400 dark:text-neutral-500">Not set</span>;

  if (field.type === "boolean") return <span>{value ? "Yes" : "No"}</span>;
  if (field.type === "image") {
    const src = String(value);
    if (!isProjectImage(src)) return <span>{src}</span>;
    return compact
      ? <img src={src} alt={field.label} className="inline-block size-5 rounded object-cover align-middle" />
      : <ZoomableImage src={src} alt={field.label}
          className="my-0.5 border border-slate-200/80 bg-slate-50/60 p-1 dark:border-neutral-800 dark:bg-neutral-950/40"
          imgClassName="max-h-[30rem] w-auto max-w-full rounded-lg object-contain" />;
  }
  if (field.type === "multi") {
    const values = Array.isArray(value) ? value.map(item => typeof item === "string" ? item : displayValue(item)) : [String(value)];
    if (compact) return <span>{values.join(", ")}</span>;
    return <span className="flex flex-wrap gap-1">{values.map(item => <span key={item} className={badge}>{item}</span>)}</span>;
  }
  if (field.type === "user" || field.type === "repository") {
    const name = refs[field.type]?.find(item => item.id === value)?.name;
    if (name !== undefined) return <span>{name}</span>;
    if (compact) return <span>{String(value)}</span>;
    return <span className="font-mono text-xs">{String(value)}</span>;
  }
  if (field.type === "artifact" || field.type === "artifacts") {
    const ids = Array.isArray(value) ? value.map(String) : [String(value)];
    const labels = ids.map(id => {
      const item = artifacts.find(artifact => artifact.id === id);
      return { id, label: item ? `${item.key} · v${item.version}` : compact ? `Artifact ${id.slice(0, 8)}` : id };
    });
    if (compact) return <span>{labels.map(item => item.label).join(", ")}</span>;
    return <span className="flex flex-wrap gap-x-2 gap-y-1">{labels.map(item => <a key={item.id}
      className="text-indigo-600 hover:underline dark:text-indigo-400" href={`#artifact-${item.id}`}>{item.label}</a>)}</span>;
  }
  if (field.type === "markdown") {
    if (compact) {
      const plain = String(value).replace(/[`*_>#[\]()]/g, "").replace(/\s+/g, " ").trim();
      return <span>{plain}</span>;
    }
    return <div className="whitespace-normal"><CommentBody text={String(value)} /></div>;
  }
  if (field.type === "json") {
    if (compact) return <code className="text-xs">{JSON.stringify(value)}</code>;
    return <code className="block whitespace-pre-wrap break-words text-xs">{displayValue(value, true)}</code>;
  }
  if (field.type === "url") {
    if (compact) return <span>{String(value)}</span>;
    return <a className="text-indigo-600 hover:underline dark:text-indigo-400" href={String(value)} target="_blank" rel="noreferrer">{String(value)}</a>;
  }
  if (field.type === "date" || field.type === "datetime") return <span>{prettyDate(field.type, value)}</span>;
  if (field.type === "ticket") {
    const text = String(value);
    return <span>{/^[1-9]\d{0,8}$/.test(text) ? `#${text}` : text}</span>;
  }
  return <span>{typeof value === "string" ? value : displayValue(value)}</span>;
}
