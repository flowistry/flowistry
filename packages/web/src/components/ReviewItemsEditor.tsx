import { Select } from "./Select.js";
import Checkbox from "./Checkbox.js";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { approvalKey, fieldText, isTemplate, reviewPort, type GraphNode, type ReviewItemConfig } from "@flowistry/core";
import { PlusIcon, TrashIcon } from "./icons.js";
import { btnSecondary, inputCls } from "./ui.js";

const formats = {
  markdown: "Markdown", text: "Plain text", choice: "Choice (answer options)", json: "JSON",
  image: "Project image", artifact: "File / artifact",
} satisfies Record<ReviewItemConfig["format"], string>;

function ChoiceOptionsInput({ label, options, onChange }: {
  label: string; options: string[]; onChange: (options: string[]) => void;
}) {
  const [text, setText] = useState(options.join(", "));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(options.join(", ")); }, [options]);
  const parse = (value: string) => value.split(",").map(option => option.trim()).filter(Boolean);
  return <label className="block">Answer options
    <input className={`${inputCls} mt-1`} aria-label={label} maxLength={3000} value={text}
      placeholder="Option A, Option B"
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; setText(options.join(", ")); }}
      onChange={e => { setText(e.target.value); onChange(parse(e.target.value)); }} />
    <span className="mt-1 block text-xs text-slate-500 dark:text-neutral-400">
      Reviewers select one answer. Separate choices with commas.</span>
  </label>;
}

export function newReviewItem(index: number): ReviewItemConfig {
  return { id: crypto.randomUUID(), name: `Document ${index}`, key: `document${index}`, format: "markdown", required: true };
}

export function reviewProblem(node: GraphNode) {
  const values = node.inputValues ?? {};
  const missing = (name: string) => !fieldText(values[name]).trim();
  if (node.approvalMode === "revise") return missing("revisedValue") ? "Provide the revised value." : null;
  if (missing("ticketId")) return "Choose a ticket or supply one with an expression.";
  if (!isTemplate(values.approvalKey) && !approvalKey.safeParse(values.approvalKey).success)
    return "Enter an approval key starting with a letter, using letters, digits, underscores or hyphens.";
  if (missing("approvalTitle")) return "Enter an approval title.";
  if (node.approvalMode === "collection") return missing("reviewCollection") ? "Provide an array of review items." : null;
  const items = node.reviewItems ?? [];
  if (!items.some(i => i.required)) return "At least one item must be required.";
  if (items.some(i => !i.name.trim() || !approvalKey.safeParse(i.key).success)) return "Each item needs a name and a valid key.";
  if (new Set(items.map(i => i.key.trim())).size !== items.length) return "Give each item a unique key.";
  if (items.some(i => {
    if (i.format !== "choice") return false;
    const options = (i.options ?? []).map(option => option.trim()).filter(Boolean);
    return options.length < 2 || new Set(options).size !== options.length;
  })) return "Each choice item needs at least two unique answer options.";
  if (items.some(i => missing(reviewPort(i)))) return "Provide a value for each review item.";
  return null;
}

export default function ReviewItemsEditor({ items, onChange, renderValue }: {
  items: ReviewItemConfig[]; onChange: (items: ReviewItemConfig[]) => void;
  renderValue: (port: string, label: string, placeholder: string) => ReactNode;
}) {
  function update(item: ReviewItemConfig, patch: Partial<ReviewItemConfig>) {
    onChange(items.map(i => {
      if (i.id !== item.id) return i;
      const next = { ...i, ...patch };
      if (next.options === undefined) delete next.options;
      if (next.allowCustomAnswer === undefined) delete next.allowCustomAnswer;
      return next;
    }));
  }
  function changeFormat(item: ReviewItemConfig, format: ReviewItemConfig["format"]) {
    update(item, {
      format,
      options: format === "choice" ? (item.options?.length ? item.options : []) : undefined,
      allowCustomAnswer: format === "choice" ? item.allowCustomAnswer : undefined,
    });
  }
  function add() {
    let index = items.length + 1;
    while (items.some(i => i.key === `document${index}`)) index++;
    onChange([...items, newReviewItem(index)]);
  }
  return <div className="space-y-3 text-sm">
    {items.map((item, index) => <fieldset key={item.id} className="min-w-0 space-y-3 rounded-lg border border-slate-200 p-3 dark:border-neutral-700">
      <legend className="px-1 text-xs font-semibold text-slate-500 dark:text-neutral-400">Item {index + 1}</legend>
      <div className="flex items-end gap-2">
        <label className="min-w-0 flex-1">Name
          <input className={`${inputCls} mt-1`} maxLength={120} value={item.name} onChange={e => update(item, { name: e.target.value })} />
        </label>
        <button type="button" aria-label={`Remove ${item.name}`} className={btnSecondary} onClick={() => onChange(items.filter(i => i.id !== item.id))}>
          <TrashIcon aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label>Key<input className={`${inputCls} mt-1 font-mono`} maxLength={64} value={item.key}
          onChange={e => update(item, { key: e.target.value.trim() })} /></label>
        <label>Format<Select label="Format" className="mt-1" value={item.format}
          onChange={value => changeFormat(item, value as ReviewItemConfig["format"])}
          options={Object.entries(formats).map(([value, label]) => ({ value, label }))} /></label>
      </div>
      {renderValue(reviewPort(item),
        item.format === "artifact" ? "Ticket artifact version ID" : item.format === "image" ? "Project image URL"
          : item.format === "choice" ? "Question or prompt" : "Value",
        item.format === "artifact" ? "{{ $json.artifactId }}" : item.format === "image" ? "{{ $json.image }}"
          : item.format === "json" ? "{{ $json }}" : item.format === "choice" ? "What should the reviewer answer?" : "{{ $json.text }}")}
      {item.format === "choice" && <>
        <ChoiceOptionsInput label={`Answer options for ${item.name || "choice item"}`}
          options={item.options ?? []} onChange={options => update(item, { options })} />
        <Checkbox checked={item.allowCustomAnswer ?? false}
          onChange={checked => update(item, { allowCustomAnswer: checked || undefined })}
          label="Allow custom answer" description="Let reviewers type their own answer." />
      </>}
      <Checkbox checked={item.required} onChange={checked => update(item, { required: checked })}
        label="Required" description="Reviewers must answer this item." />
    </fieldset>)}
    <button type="button" className={btnSecondary} disabled={items.length >= 30} onClick={add}>
      <PlusIcon className="size-4" aria-hidden="true" />Add review item
    </button>
  </div>;
}
