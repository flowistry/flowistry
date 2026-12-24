import type { ReactNode } from "react";

interface Props {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}

/** Reusable checkbox card: the whole row is clickable and the card highlights when checked. */
export default function Checkbox({ checked, onChange, label, description, disabled = false, className = "" }: Props) {
  return <label className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-indigo-500 ${
    disabled ? "cursor-default opacity-60" : "cursor-pointer"
  } ${
    checked
      ? "border-indigo-400 bg-indigo-50/70 dark:border-indigo-500/60 dark:bg-indigo-500/10"
      : "border-slate-200 bg-white hover:border-indigo-300 hover:bg-slate-50 dark:border-neutral-800 dark:bg-neutral-900/40 dark:hover:border-indigo-500/40 dark:hover:bg-neutral-800/60"
  } ${className}`}>
    <input type="checkbox" className="size-4 shrink-0 accent-indigo-600 dark:accent-indigo-400" checked={checked}
      disabled={disabled} onChange={e => onChange(e.target.checked)} />
    <span className="min-w-0 flex-1">
      <span className="block font-medium text-slate-900 dark:text-neutral-100">{label}</span>
      {description !== undefined && description !== "" &&
        <span className="mt-0.5 block text-xs text-slate-500 dark:text-neutral-400">{description}</span>}
    </span>
  </label>;
}
