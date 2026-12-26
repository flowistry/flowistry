import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { FileIcon, RunningIcon, UploadIcon, XIcon } from "./icons.js";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function matchesAccept(file: File, accept: string | undefined): boolean {
  if (accept === undefined || accept.trim() === "") return true;
  const rules = accept.split(",").map(rule => rule.trim().toLowerCase()).filter(Boolean);
  if (rules.length === 0) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return rules.some(rule => {
    if (rule.startsWith(".")) return name.endsWith(rule);
    if (rule === "image/*" && /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(name)) return true;
    if (rule.endsWith("/*")) return type.startsWith(rule.slice(0, -1));
    return type === rule;
  });
}

/** Dashed drag-and-drop upload area with click/keyboard file picking and a selected-file state. */
export default function FileDropzone({
  id, label, prompt, activePrompt, hint, accept, disabled = false, busy = false, busyLabel,
  fileName, fileSize, thumbnail, maxSize, onFile, onClear, clearLabel, className,
}: {
  id?: string | undefined;
  /** Accessible label for the file input. */
  label: string;
  prompt: string;
  activePrompt?: string | undefined;
  hint?: string | undefined;
  accept?: string | undefined;
  disabled?: boolean | undefined;
  busy?: boolean | undefined;
  busyLabel?: string | undefined;
  fileName?: string | undefined;
  fileSize?: number | undefined;
  /** Optional thumbnail shown instead of the file icon in the selected state. */
  thumbnail?: ReactNode | undefined;
  /** Maximum file size in bytes; larger files are rejected before upload. */
  maxSize?: number | undefined;
  onFile: (file: File) => void;
  onClear?: (() => void) | undefined;
  clearLabel?: string | undefined;
  className?: string | undefined;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState("");
  const selected = fileName !== undefined && fileName !== "";
  const blocked = disabled || busy;

  function choose(file: File | undefined) {
    if (file === undefined || blocked) return;
    if (!matchesAccept(file, accept)) {
      setError("This file type isn't supported.");
      return;
    }
    if (maxSize !== undefined && file.size > maxSize) {
      setError(`File is too large. Maximum size is ${formatSize(maxSize)}.`);
      return;
    }
    setError("");
    onFile(file);
  }

  function onDragEnter(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (blocked || inputRef.current?.matches(":disabled")) return;
    if (!event.dataTransfer.types.includes("Files")) return;
    dragDepth.current += 1;
    setDragActive(true);
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!blocked && !inputRef.current?.matches(":disabled")) event.dataTransfer.dropEffect = "copy";
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = 0;
    setDragActive(false);
    if (blocked || inputRef.current?.matches(":disabled")) return;
    choose(event.dataTransfer.files?.[0]);
  }

  const tone = dragActive && !blocked
    ? "border-indigo-400 bg-indigo-50/70 ring-2 ring-indigo-500/15 dark:border-indigo-400/70 dark:bg-indigo-500/10"
    : `border-slate-300 bg-slate-50/60 dark:border-neutral-700 dark:bg-neutral-950/30 ${
      !blocked ? "hover:border-indigo-300 hover:bg-slate-50 dark:hover:border-indigo-500/50 dark:hover:bg-neutral-900/50" : ""
    }`;

  return <div
    className={`relative rounded-xl border border-dashed transition-colors ${tone} ${disabled && !busy ? "opacity-60" : ""} ${className ?? ""}`}
    onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
    <input ref={inputRef} id={id} type="file" accept={accept} disabled={blocked} aria-label={label}
      className="sr-only" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; choose(file); }} />
    <button type="button" disabled={blocked} onClick={() => inputRef.current?.click()}
      className="flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[11px] px-4 py-4 text-center outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 disabled:cursor-default">
      {busy
        ? <span role="status" className="flex max-w-full items-center gap-2 text-sm text-slate-600 dark:text-neutral-300">
            <RunningIcon aria-hidden="true" className="size-4 shrink-0 animate-spin text-indigo-500" />
            <span className="truncate">{busyLabel ?? (selected ? `Uploading ${fileName}…` : "Uploading…")}</span>
          </span>
        : selected
          ? <span className="flex w-full min-w-0 items-center gap-3 pr-6 text-left">
              <span className={`grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg ${
                thumbnail !== undefined
                  ? "border border-slate-200 bg-slate-100 dark:border-neutral-700 dark:bg-neutral-800"
                  : "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300"}`}>
                {thumbnail ?? <FileIcon aria-hidden="true" className="size-4.5" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-slate-900 dark:text-neutral-100">{fileName}</span>
                <span className="mt-0.5 block truncate text-xs text-slate-500 dark:text-neutral-400">
                  {fileSize !== undefined ? `${formatSize(fileSize)}. Click or drop to replace.` : "Click or drop to replace."}
                </span>
              </span>
            </span>
          : <>
              <span className={`grid size-9 place-items-center rounded-full transition-colors ${
                dragActive ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200"
                  : "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300"}`}>
                <UploadIcon aria-hidden="true" className="size-4" />
              </span>
              <span className={`text-sm font-medium ${dragActive ? "text-indigo-700 dark:text-indigo-200" : "text-slate-700 dark:text-neutral-200"}`}>
                {dragActive ? activePrompt ?? prompt : prompt}
              </span>
              {hint !== undefined && hint !== "" && <span className="text-xs text-slate-500 dark:text-neutral-400">{hint}</span>}
            </>}
    </button>
    {onClear !== undefined && !blocked && <button type="button" onClick={() => { setError(""); onClear(); }}
      aria-label={clearLabel ?? "Remove file"} title={clearLabel ?? "Remove file"}
      className="absolute right-2 top-2 grid size-7 cursor-pointer place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-neutral-500 dark:hover:bg-white/10 dark:hover:text-neutral-200">
      <XIcon aria-hidden="true" className="size-3.5" />
    </button>}
    {error !== "" && <p role="alert" className="px-3 pb-2.5 text-center text-xs text-red-600 dark:text-red-400">{error}</p>}
  </div>;
}
