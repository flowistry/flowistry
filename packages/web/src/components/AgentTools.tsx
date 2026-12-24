import { useMemo, useState } from "react";
import {
  pipelineToolKey, resolveToolSettings, selectedTools, toolCatalog, toolDefinitions, toolGroups,
  type IconName, type PipelineToolDefinition, type ToolDefinition, type ToolKind, type ToolSettingField,
  type ToolSettingValue, type ToolSettings, type ToolSettingsValues,
} from "@flowistry/core";
import Modal from "./Modal.js";
import Tooltip from "./Tooltip.js";
import { Select } from "./Select.js";
import { iconFor } from "./iconMap.js";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, SearchIcon, SettingsIcon, WrenchIcon, XIcon } from "./icons.js";
import { btnPrimary, inputCls } from "./ui.js";

const toggleSelection = <T,>(list: readonly T[], value: T): T[] =>
  list.includes(value) ? list.filter(item => item !== value) : [...list, value];

interface ToolChoice {
  key: string;
  label: string;
  hint: string;
  icon: IconName;
  settings: readonly ToolSettingField[];
  functionName?: string | undefined;
  pipeline?: PipelineToolDefinition | undefined;
}

const staticChoice = (tool: ToolDefinition): ToolChoice => ({
  key: tool.kind, label: tool.label, hint: tool.hint, icon: tool.icon, settings: tool.settings ?? [],
});

const pipelineChoice = (tool: PipelineToolDefinition): ToolChoice => ({
  key: tool.key, label: tool.label, hint: tool.description, icon: tool.icon, settings: tool.settings,
  functionName: tool.name, pipeline: tool,
});

const compactSelectCls = "flex h-8 w-full cursor-pointer items-center gap-2 rounded-md border border-slate-300 bg-white px-2.5 text-xs text-slate-900 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100 dark:focus:ring-indigo-500/20";

/** Compact icon tiles shown in the node editor, with a button to open the full picker. */
export function AgentToolsSummary({ id, selected, selectedPipelineTools, pipelineTools, onEdit }: {
  id: string;
  selected: readonly ToolKind[];
  selectedPipelineTools: readonly string[];
  pipelineTools: readonly PipelineToolDefinition[];
  onEdit: (toolKey?: string) => void;
}) {
  const selectedPipelineSet = new Set(selectedPipelineTools);
  const items = [
    ...selectedTools(selected).map(staticChoice),
    ...pipelineTools.filter(tool => selectedPipelineSet.has(tool.id)).map(pipelineChoice),
  ];
  return <section aria-labelledby={id}
    className="rounded-xl border border-slate-200/80 bg-slate-50/65 p-3.5 dark:border-neutral-800 dark:bg-neutral-950/35">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-baseline gap-2">
          <h3 id={id} className="text-sm leading-5 font-semibold text-slate-900 dark:text-neutral-100">Tools</h3>
          <span className="text-[11px] tabular-nums text-slate-400 dark:text-neutral-500">
            {selected.length + selectedPipelineTools.length}/{toolDefinitions.length + pipelineTools.length}
          </span>
        </div>
        <p className="mt-0.5 text-xs leading-4 text-slate-500 dark:text-neutral-400">
          What this Agent may call on every step.
        </p>
      </div>
      <button type="button" onClick={() => onEdit()}
        className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 shadow-sm transition-colors hover:border-indigo-300 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-indigo-500/60 dark:hover:text-indigo-300">
        <SettingsIcon aria-hidden="true" className="size-3.5" />
        Edit tools
      </button>
    </div>
    {items.length === 0
      ? <p className="mt-3 rounded-lg border border-dashed border-slate-200/90 px-3 py-2.5 text-xs text-slate-500 dark:border-neutral-800 dark:text-neutral-400">
          No tools selected yet.
        </p>
      : <div className="mt-2.5 space-y-0.5">
          {items.map(item => {
            const ToolIcon = iconFor(item.icon);
            return <Tooltip key={item.key} title={item.label} description={item.hint} className="block min-w-0">
              <button type="button" onClick={() => onEdit(item.key)}
                aria-label={`Edit tools — ${item.label}`}
                className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:hover:bg-neutral-800/60">
                <span className={`grid size-5 shrink-0 place-items-center rounded-md text-white ${
                  item.pipeline !== undefined ? "bg-violet-600 dark:bg-violet-500" : "bg-indigo-600 dark:bg-indigo-500"}`}>
                  <ToolIcon aria-hidden="true" className="size-3" />
                </span>
                <span className="min-w-0 flex-1 truncate text-xs leading-5 text-slate-700 dark:text-neutral-300">{item.label}</span>
              </button>
            </Tooltip>;
          })}
        </div>}
  </section>;
}

function ToolSettingFields({ settings, values, onChange }: {
  settings: readonly ToolSettingField[];
  values: ToolSettingsValues;
  onChange: (values: ToolSettingsValues) => void;
}) {
  if (settings.length === 0) return null;
  function setValue(key: string, value: ToolSettingValue): void {
    onChange({ ...values, [key]: value });
  }
  return <div className="mt-3 space-y-3">
    {settings.map(field => {
      const value = values[field.key];
      if (field.type === "boolean") {
        const on = value === true;
        return <button key={field.key} type="button" role="switch" aria-checked={on}
          onClick={() => setValue(field.key, !on)}
          className="flex w-full cursor-pointer items-start justify-between gap-3 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500">
          <span className="min-w-0">
            <span className="block text-xs font-medium text-slate-700 dark:text-neutral-200">{field.label}</span>
            {field.description !== undefined && <span className="mt-0.5 block text-[11px] leading-4 text-slate-500 dark:text-neutral-400">{field.description}</span>}
          </span>
          <span aria-hidden="true" className={`relative mt-0.5 h-4 w-7 shrink-0 rounded-full transition-colors ${
            on ? "bg-indigo-600 dark:bg-indigo-500" : "bg-slate-300 dark:bg-neutral-600"}`}>
            <span className={`absolute left-0.5 top-0.5 size-3 rounded-full bg-white shadow-sm transition-transform ${
              on ? "translate-x-3" : ""}`} />
          </span>
        </button>;
      }
      if (field.type === "string" && (field.options?.length ?? 0) > 0) {
        return <label key={field.key} className="block">
          <span className="block text-xs font-medium text-slate-700 dark:text-neutral-200">{field.label}</span>
          <Select label={field.label} value={typeof value === "string" ? value : String(field.defaultValue)}
            onChange={next => setValue(field.key, next)} className="mt-1"
            buttonClassName={compactSelectCls} options={field.options ?? []} />
          {field.description !== undefined && <span className="mt-1 block text-[11px] leading-4 text-slate-500 dark:text-neutral-400">{field.description}</span>}
        </label>;
      }
      return <label key={field.key} className="block">
        <span className="block text-xs font-medium text-slate-700 dark:text-neutral-200">{field.label}</span>
        {field.type === "number"
          ? <input className={`${inputCls} mt-1 h-8 text-xs tabular-nums`} type="number" min={field.min} max={field.max}
              step={field.step ?? "any"} value={typeof value === "number" ? String(value) : String(field.defaultValue)}
              onChange={e => {
                const parsed = Number(e.target.value);
                setValue(field.key, e.target.value.trim() !== "" && Number.isFinite(parsed) ? parsed : field.defaultValue);
              }} />
          : <input className={`${inputCls} mt-1 h-8 font-mono text-xs`} maxLength={field.maxLength ?? 500}
              placeholder={field.placeholder} value={typeof value === "string" ? value : String(field.defaultValue ?? "")}
              onChange={e => setValue(field.key, e.target.value)} />}
        {field.description !== undefined && <span className="mt-1 block text-[11px] leading-4 text-slate-500 dark:text-neutral-400">{field.description}</span>}
      </label>;
    })}
  </div>;
}

/** Two-column tool picker: catalog on the left, selected tools and their settings on the right. */
export function AgentToolsModal({ selected, selectedPipelineTools, pipelineTools, onChange, onPipelineToolsChange,
  toolSettings, onToolSettingsChange, initialExpandedTool, onClose }: {
  selected: ToolKind[];
  selectedPipelineTools: string[];
  pipelineTools: readonly PipelineToolDefinition[];
  onChange: (next: ToolKind[]) => void;
  onPipelineToolsChange: (next: string[]) => void;
  toolSettings: ToolSettings;
  onToolSettingsChange: (key: string, values: ToolSettingsValues) => void;
  initialExpandedTool?: string | undefined;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [openGroups, setOpenGroups] = useState<Set<string>>(() =>
    new Set(["pipeline-tools", ...toolGroups.map(group => group.id)]));
  const [expandedKey, setExpandedKey] = useState<string | null>(initialExpandedTool ?? null);
  const selectedSet = useMemo(() => new Set<string>(selected), [selected]);
  const selectedPipelineSet = useMemo(() => new Set(selectedPipelineTools), [selectedPipelineTools]);
  const chosen = useMemo(() => [
    ...selectedTools(selected).map(staticChoice),
    ...pipelineTools.filter(tool => selectedPipelineSet.has(tool.id)).map(pipelineChoice),
  ], [selected, pipelineTools, selectedPipelineSet]);
  const needle = query.trim().toLowerCase();
  const searching = needle !== "";

  type CatalogRow = { choice: ToolChoice; checked: boolean; toggle: () => void };
  const groups: Array<{ id: string; label: string; icon: IconName; rows: CatalogRow[]; allCount: number; chosenCount: number }> = [];
  const pipelineRows: CatalogRow[] = pipelineTools
    .filter(tool => !searching || `${tool.label} ${tool.description} ${tool.name} ${tool.pipelineName}`.toLowerCase().includes(needle))
    .map(tool => ({
      choice: pipelineChoice(tool),
      checked: selectedPipelineSet.has(tool.id),
      toggle: () => togglePipelineTool(tool.id),
    }));
  if (pipelineRows.length > 0) {
    groups.push({
      id: "pipeline-tools", label: "Pipeline tools", icon: "workflow", rows: pipelineRows,
      allCount: pipelineTools.length,
      chosenCount: pipelineTools.filter(tool => selectedPipelineSet.has(tool.id)).length,
    });
  }
  for (const group of toolGroups) {
    const all = toolDefinitions.filter(tool => tool.group === group.id);
    const rows = searching
      ? all.filter(tool => `${tool.label} ${tool.hint} ${group.label}`.toLowerCase().includes(needle))
      : all;
    if (rows.length === 0) continue;
    groups.push({
      id: group.id, label: group.label, icon: group.icon,
      rows: rows.map(tool => ({
        choice: staticChoice(tool),
        checked: selectedSet.has(tool.kind),
        toggle: () => toggleStaticTool(tool.kind),
      })),
      allCount: all.length,
      chosenCount: all.filter(tool => selectedSet.has(tool.kind)).length,
    });
  }

  function toggleGroup(groupId: string) {
    setOpenGroups(current => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  function toggleStaticTool(kind: ToolKind) {
    const next = toggleSelection(selected, kind);
    onChange(next);
    if (expandedKey === kind && !next.includes(kind)) setExpandedKey(null);
  }

  function togglePipelineTool(id: string) {
    const next = toggleSelection(selectedPipelineTools, id);
    onPipelineToolsChange(next);
    const key = pipelineToolKey(id);
    if (expandedKey === key && !next.includes(id)) setExpandedKey(null);
  }

  return <Modal title="Edit tools"
    description="Choose the tools this Agent may call and expand a selected tool to edit its settings."
    onClose={onClose} width="max-w-5xl"
    footer={<>
      <span className="mr-auto self-center text-xs text-slate-400 dark:text-neutral-500">Changes apply when you save the node.</span>
      <button className={btnPrimary} onClick={onClose}>Done</button>
    </>}>
    <div className="grid min-h-0 gap-4 md:h-[min(64vh,36rem)] md:grid-cols-2 md:grid-rows-1">
      <section aria-label="Available tools"
        className="flex max-h-[42vh] min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/65 md:h-full md:max-h-none dark:border-neutral-800 dark:bg-neutral-950/35">
        <div className="shrink-0 border-b border-slate-200/70 px-3.5 py-3 dark:border-neutral-800/70">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Available tools</h3>
            <span className="text-[11px] tabular-nums text-slate-400 dark:text-neutral-500">
              {selected.length + selectedPipelineTools.length}/{toolDefinitions.length + pipelineTools.length} selected
            </span>
          </div>
          <div className="relative mt-2">
            <SearchIcon aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400 dark:text-neutral-500" />
            <input type="text" value={query} onChange={e => setQuery(e.target.value)}
              aria-label="Search tools" placeholder="Search tools…"
              className="h-8 w-full rounded-lg border border-slate-200/90 bg-white/85 pr-8 pl-8 text-xs text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-100 dark:placeholder:text-neutral-500 dark:focus:border-indigo-500/60" />
            {query !== "" && <button type="button" aria-label="Clear tool search" onClick={() => setQuery("")}
              className="absolute right-1.5 top-1/2 grid size-5 -translate-y-1/2 cursor-pointer place-items-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:hover:bg-neutral-800 dark:hover:text-neutral-200">
              <XIcon aria-hidden="true" className="size-3" />
            </button>}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {groups.length === 0 && <p className="px-2 py-3 text-xs text-slate-500 dark:text-neutral-400">
            No tools match “{query.trim()}”.</p>}
          <ul className="space-y-1">
            {groups.map(({ id: groupId, label, icon, rows, allCount, chosenCount }) => {
              const open = searching || openGroups.has(groupId);
              const GroupIcon = iconFor(icon);
              return <li key={groupId}>
                <button type="button" aria-expanded={open} aria-controls={`picker-group-${groupId}`}
                  disabled={searching} onClick={() => toggleGroup(groupId)}
                  className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 disabled:cursor-default ${
                    searching ? "" : "cursor-pointer hover:bg-white hover:dark:bg-neutral-800/50"}`}>
                  {open ? <ChevronDownIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400 dark:text-neutral-500" />
                    : <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400 dark:text-neutral-500" />}
                  <GroupIcon aria-hidden="true" className={`size-3.5 shrink-0 ${
                    open ? "text-indigo-500 dark:text-indigo-400" : "text-slate-400 dark:text-neutral-500"}`} />
                  <span className={`min-w-0 flex-1 truncate text-xs font-medium ${
                    open ? "text-slate-800 dark:text-neutral-100" : "text-slate-600 dark:text-neutral-300"}`}>{label}</span>
                  <span className={`text-[11px] tabular-nums ${
                    chosenCount > 0 ? "font-medium text-indigo-600 dark:text-indigo-300" : "text-slate-400 dark:text-neutral-500"}`}>
                    {chosenCount}/{allCount}
                  </span>
                </button>
                {open && <ul id={`picker-group-${groupId}`} className="mb-1 ml-5 space-y-0.5 border-l border-slate-200/80 pl-1.5 dark:border-neutral-800">
                  {rows.map(({ choice, checked, toggle }) => {
                    const ToolIcon = iconFor(choice.icon);
                    return <li key={choice.key}>
                      <Tooltip title={choice.label} description={choice.hint} className="block min-w-0">
                        <label className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 transition-colors focus-within:ring-2 focus-within:ring-indigo-500/50 ${
                          checked
                            ? "bg-indigo-50/65 dark:bg-indigo-500/[0.08]"
                            : "hover:bg-white dark:hover:bg-neutral-800/50"}`}>
                          <input type="checkbox" className="sr-only" checked={checked} onChange={toggle} />
                          <span className={`grid size-5 shrink-0 place-items-center rounded-md ring-1 transition-colors ${
                            checked
                              ? "bg-indigo-600 text-white ring-indigo-600 dark:bg-indigo-500 dark:ring-indigo-500"
                              : "bg-white text-slate-500 ring-slate-200/90 dark:bg-neutral-800/70 dark:text-neutral-400 dark:ring-neutral-700/80"}`}>
                            <ToolIcon aria-hidden="true" className="size-3" />
                          </span>
                          <span className={`min-w-0 flex-1 truncate text-xs leading-5 ${
                            checked ? "font-medium text-slate-900 dark:text-neutral-100" : "text-slate-600 dark:text-neutral-300"}`}>
                            {choice.label}
                          </span>
                          <span className={`grid size-3.5 shrink-0 place-items-center rounded border transition-colors ${
                            checked
                              ? "border-indigo-600 bg-indigo-600 text-white dark:border-indigo-500 dark:bg-indigo-500"
                              : "border-slate-300/90 bg-white/80 text-transparent dark:border-neutral-600 dark:bg-neutral-900/40"}`}>
                            <CheckIcon aria-hidden="true" className="size-2.5" strokeWidth={3} />
                          </span>
                        </label>
                      </Tooltip>
                    </li>;
                  })}
                </ul>}
              </li>;
            })}
          </ul>
        </div>
      </section>

      <section aria-label="Selected tools"
        className="flex max-h-[42vh] min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/65 md:h-full md:max-h-none dark:border-neutral-800 dark:bg-neutral-950/35">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200/70 px-3.5 py-3 dark:border-neutral-800/70">
          <div className="flex items-baseline gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Selected tools</h3>
            <span className="text-[11px] tabular-nums text-slate-400 dark:text-neutral-500">{chosen.length}</span>
          </div>
          {chosen.length > 0 && <button type="button"
            onClick={() => { onChange([]); onPipelineToolsChange([]); setExpandedKey(null); }}
            className="cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:bg-white hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200">
            Clear all
          </button>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {chosen.length === 0
            ? <div className="flex h-full min-h-40 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200/90 px-4 py-6 text-center dark:border-neutral-800">
                <WrenchIcon aria-hidden="true" className="size-5 text-slate-300 dark:text-neutral-600" />
                <p className="mt-2 text-xs font-medium text-slate-600 dark:text-neutral-300">No tools selected</p>
                <p className="mt-0.5 text-[11px] leading-4 text-slate-400 dark:text-neutral-500">
                  Pick tools from the catalog to add them here.
                </p>
              </div>
            : <ul className="space-y-1">
                {chosen.map(choice => {
                  const open = expandedKey === choice.key;
                  const ToolIcon = iconFor(choice.icon);
                  const customized = toolSettings[choice.key] !== undefined;
                  const values = resolveToolSettings({ settings: choice.settings }, toolSettings[choice.key]);
                  const remove = choice.pipeline !== undefined
                    ? () => togglePipelineTool(choice.pipeline!.id)
                    : () => toggleStaticTool(choice.key as ToolKind);
                  return <li key={choice.key}
                    className={`overflow-hidden rounded-lg border transition-colors ${
                      open
                        ? "border-indigo-200 bg-white shadow-sm dark:border-indigo-500/40 dark:bg-neutral-900/70"
                        : "border-slate-200/80 bg-white/70 dark:border-neutral-800 dark:bg-neutral-900/40"}`}>
                    <div className="flex items-center gap-1 pr-1.5">
                      <Tooltip title={choice.label} description={choice.hint} className="min-w-0 flex-1">
                        <button type="button" aria-expanded={open} aria-controls={`selected-tool-${choice.key}`}
                          onClick={() => setExpandedKey(open ? null : choice.key)}
                          className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-50/80 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:hover:bg-neutral-800/50">
                          <ChevronRightIcon aria-hidden="true" className={`size-3.5 shrink-0 text-slate-400 transition-transform dark:text-neutral-500 ${
                            open ? "rotate-90 text-indigo-500 dark:text-indigo-400" : ""}`} />
                          <span className={`grid size-5 shrink-0 place-items-center rounded-md text-white ${
                            choice.pipeline !== undefined ? "bg-violet-600 dark:bg-violet-500" : "bg-indigo-600 dark:bg-indigo-500"}`}>
                            <ToolIcon aria-hidden="true" className="size-3" />
                          </span>
                          <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-800 dark:text-neutral-100">{choice.label}</span>
                          {customized && <span title="Custom settings"
                            className="size-1.5 shrink-0 rounded-full bg-indigo-500 dark:bg-indigo-400" />}
                        </button>
                      </Tooltip>
                      <button type="button" title={`Remove ${choice.label}`} aria-label={`Remove ${choice.label}`}
                        onClick={remove}
                        className="grid size-6 shrink-0 cursor-pointer place-items-center rounded text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 dark:text-neutral-500 dark:hover:bg-red-500/10 dark:hover:text-red-400">
                        <XIcon aria-hidden="true" className="size-3.5" />
                      </button>
                    </div>
                    {open && <div id={`selected-tool-${choice.key}`}
                      className="border-t border-slate-200/70 px-3 pb-3 pt-2.5 dark:border-neutral-800/70">
                      <p className="text-xs leading-5 text-slate-500 dark:text-neutral-400">{choice.hint}</p>
                      {choice.pipeline !== undefined && <p className="mt-1 text-[11px] leading-4 text-slate-400 dark:text-neutral-500">
                        Tool name <code className="font-mono text-slate-500 dark:text-neutral-400">{choice.functionName}</code>
                        {" · "}starts at input node <span className="font-medium text-slate-500 dark:text-neutral-400">{choice.pipeline.inputNodeLabel}</span>
                      </p>}
                      {choice.settings.length > 0
                        ? <ToolSettingFields settings={choice.settings} values={values}
                            onChange={next => onToolSettingsChange(choice.key, next)} />
                        : <p className="mt-2 text-[11px] text-slate-400 dark:text-neutral-500">No configurable settings.</p>}
                    </div>}
                  </li>;
                })}
              </ul>}
        </div>
      </section>
    </div>
  </Modal>;
}
