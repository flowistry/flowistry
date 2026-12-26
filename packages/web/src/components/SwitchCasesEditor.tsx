import { useRef, type ReactNode } from "react";
import { SWITCH_CASE_LIMIT, type SwitchCase } from "@flowistry/core";
import { ChevronDownIcon, ChevronUpIcon, PlusIcon, TrashIcon } from "./icons.js";
import { btnSecondary, inputCls } from "./ui.js";

const control = "grid size-8 shrink-0 cursor-pointer place-items-center rounded-md text-slate-600 transition-colors enabled:hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-30 dark:text-neutral-300 dark:enabled:hover:bg-neutral-800";

export default function SwitchCasesEditor({ cases, onChange, renderValue }: {
  cases: SwitchCase[];
  onChange: (cases: SwitchCase[]) => void;
  renderValue: (port: string, label: string) => ReactNode;
}) {
  // A newly added case must never inherit the wires of a case removed in this edit.
  const reserved = useRef(new Set(cases.map(item => item.id)));
  function add() {
    let number = 1;
    while (reserved.current.has(`case_${number}`)) number++;
    const id = `case_${number}`;
    reserved.current.add(id);
    onChange([...cases, { id }]);
  }
  function move(from: number, to: number) {
    const next = [...cases];
    next.splice(from, 1);
    next.splice(to, 0, cases[from]!);
    onChange(next);
  }
  return <section className="space-y-2.5 text-sm" aria-label="Cases">
    <p className="text-xs leading-5 text-slate-600 dark:text-neutral-400">
      Cases run from top to bottom. The first equal value selects the output.
    </p>
    {cases.map((item, index) => <fieldset key={item.id}
      className="min-w-0 space-y-2 rounded-lg border border-slate-200 px-3 pb-3 pt-1 dark:border-neutral-700">
      <legend className="px-1 text-xs font-medium text-violet-700 dark:text-violet-300">
        <code>{item.id}</code>
      </legend>
      <div className="flex items-center gap-1">
        <input className={`${inputCls} mr-1 min-w-0`} maxLength={80} value={item.label ?? ""}
          aria-label={`Output label for ${item.id}`} placeholder="Output label (optional)"
          onChange={e => onChange(cases.map(c => c === item ? { ...c, label: e.target.value } : c))} />
        <button type="button" className={control} aria-label={`Move ${item.id} up`} title="Move up"
          disabled={index === 0} onClick={() => move(index, index - 1)}>
          <ChevronUpIcon className="size-4" aria-hidden="true" />
        </button>
        <button type="button" className={control} aria-label={`Move ${item.id} down`} title="Move down"
          disabled={index === cases.length - 1} onClick={() => move(index, index + 1)}>
          <ChevronDownIcon className="size-4" aria-hidden="true" />
        </button>
        <button type="button" className={`${control} enabled:hover:text-red-600 dark:enabled:hover:text-red-400`}
          aria-label={`Remove ${item.id}`} title="Remove case and its connections" disabled={cases.length === 1}
          onClick={() => onChange(cases.filter(c => c !== item))}>
          <TrashIcon className="size-4" aria-hidden="true" />
        </button>
      </div>
      {renderValue(item.id, "Equals")}
    </fieldset>)}
    <button type="button" className={btnSecondary} onClick={add} disabled={cases.length >= SWITCH_CASE_LIMIT}>
      <PlusIcon className="size-4" aria-hidden="true" /> Add case
    </button>
    <div className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs leading-5 text-slate-600 dark:border-neutral-700 dark:text-neutral-400">
      <strong>Default</strong> runs if no case matches. The next node can read the original value
      in <code>$json.value</code> and the selected output ID in <code>$json.route</code>.
    </div>
  </section>;
}
