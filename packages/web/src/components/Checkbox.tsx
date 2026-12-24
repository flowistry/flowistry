import { useEffect, useRef, type ReactNode } from "react";

interface Props {
  id?: string;
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}

/** Reusable checkbox card: the whole row is clickable and the card highlights when checked. */
export default function Checkbox({ id, checked, indeterminate = false, onChange, label, description, disabled = false, className = "" }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (inputRef.current) inputRef.current.indeterminate = indeterminate; }, [indeterminate]);
  return <label className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-sm transition-colors ${
    disabled ? "cursor-default opacity-60" : "cursor-pointer"
  } ${
    checked
      ? "border-indigo-400 bg-indigo-50/70 dark:border-indigo-500/60 dark:bg-indigo-500/10"
      : "border-slate-200 bg-white hover:border-indigo-300 hover:bg-slate-50 dark:border-neutral-800 dark:bg-neutral-900/40 dark:hover:border-indigo-500/40 dark:hover:bg-neutral-800/60"
  } ${className}`}>
    <input ref={inputRef} id={id} type="checkbox" className="size-4 shrink-0 accent-indigo-600 outline-none dark:accent-indigo-400" checked={checked}
      disabled={disabled} onChange={e => onChange(e.target.checked)} />
    <span className="min-w-0 flex-1">
      <span className="block font-medium text-slate-900 dark:text-neutral-100">{label}</span>
      {description !== undefined && description !== "" &&
        <span className="block text-xs text-slate-500 dark:text-neutral-400">{description}</span>}
    </span>
  </label>;
}
