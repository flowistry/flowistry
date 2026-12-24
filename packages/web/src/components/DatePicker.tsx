import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/dom";
import { CalendarIcon, ChevronDownIcon, ChevronRightIcon } from "./icons.js";
import { inputCls } from "./ui.js";

const WEEKDAYS = Array.from({ length: 7 }, (_, index) =>
  new Date(2024, 0, 1 + index).toLocaleDateString(undefined, { weekday: "short" }));
const HOURS = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, "0"));
const MINUTES = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, "0"));
const pad2 = (value: number) => String(value).padStart(2, "0");

interface Ymd { year: number; month: number; day: number }

function today(): Ymd {
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
}

function timeNow(): string {
  const now = new Date();
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

function parseYmd(value: string): Ymd | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const check = new Date(year, month, day);
  if (check.getFullYear() !== year || check.getMonth() !== month || check.getDate() !== day) return null;
  return { year, month, day };
}

function parseTime(value: string): string {
  const match = /T(\d{2}):(\d{2})/.exec(value);
  return match !== null ? `${match[1]}:${match[2]}` : "";
}

function isoDate({ year, month, day }: Ymd): string {
  return `${year}-${pad2(month + 1)}-${pad2(day)}`;
}

const calendarButton = "grid size-7 cursor-pointer place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100";
const timeSelect = "h-8 cursor-pointer appearance-none rounded-lg border border-slate-300 bg-white pl-2.5 pr-6 text-xs tabular-nums text-slate-700 outline-none transition-colors hover:border-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 dark:border-neutral-700 dark:bg-neutral-950/50 dark:text-neutral-200 dark:hover:border-neutral-600 dark:[color-scheme:dark]";

/** Button that shows the chosen date and opens a compact calendar popover; datetime adds time selects. */
export default function DatePicker({ kind, value, onChange, ariaLabel, className = "", disabled = false, placeholder }: {
  kind: "date" | "datetime";
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string | undefined;
  disabled?: boolean | undefined;
  placeholder?: string | undefined;
}) {
  const isDateTime = kind === "datetime";
  const selected = parseYmd(value);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<{ year: number; month: number }>(() => {
    const base = selected ?? today();
    return { year: base.year, month: base.month };
  });
  const [fallbackTime, setFallbackTime] = useState(timeNow);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const selectedTime = parseTime(value);
  const time = selectedTime || fallbackTime;
  const hour = time.slice(0, 2);
  const minute = time.slice(3, 5);
  const currentDay = today();

  const triggerLabel = selected === null
    ? placeholder ?? (isDateTime ? "Pick date and time" : "Pick a date")
    : isDateTime
      ? new Date(selected.year, selected.month, selected.day, Number(hour), Number(minute))
          .toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
      : new Date(selected.year, selected.month, selected.day).toLocaleDateString(undefined, { dateStyle: "medium" });

  function closePicker(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  }

  function openPicker() {
    if (disabled) return;
    const base = selected ?? today();
    setFallbackTime(timeNow());
    setView({ year: base.year, month: base.month });
    setOpen(true);
  }

  function shiftMonth(delta: number) {
    setView(current => {
      const next = new Date(current.year, current.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  function applyTime(nextTime: string) {
    const base = selected ?? today();
    onChange(`${isoDate(base)}T${nextTime}`);
  }

  function chooseDay(year: number, month: number, day: number) {
    if (isDateTime) {
      onChange(`${isoDate({ year, month, day })}T${time}`);
      return;
    }
    onChange(isoDate({ year, month, day }));
    closePicker(true);
  }

  function chooseToday() {
    const now = new Date();
    const date = { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
    if (isDateTime) {
      onChange(`${isoDate(date)}T${time}`);
      setView({ year: date.year, month: date.month });
      return;
    }
    onChange(isoDate(date));
    closePicker(true);
  }

  useEffect(() => {
    if (!open) return;
    const triggerNode = triggerRef.current;
    const panelNode = panelRef.current;
    if (triggerNode === null || panelNode === null) return;
    const trigger: HTMLButtonElement = triggerNode;
    const panel: HTMLDivElement = panelNode;
    const stop = autoUpdate(trigger, panel, () => {
      void computePosition(trigger, panel, {
        strategy: "fixed",
        placement: "bottom-start",
        middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
      }).then(({ x, y }) => {
        if (panelRef.current !== panel) return;
        panel.style.left = `${x}px`;
        panel.style.top = `${y}px`;
        if (panel.style.visibility !== "visible") {
          panel.style.visibility = "visible";
          panel.focus({ preventScroll: true });
        }
      });
    });
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (trigger.contains(target) || panel.contains(target)) return;
      setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.focus({ preventScroll: true });
    }
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      stop();
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const first = new Date(view.year, view.month, 1);
  const startOffset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
  const cellCount = Math.ceil((startOffset + daysInMonth) / 7) * 7;
  const cells = Array.from({ length: cellCount }, (_, index) => {
    const date = new Date(view.year, view.month, 1 + index - startOffset);
    return { year: date.getFullYear(), month: date.getMonth(), day: date.getDate(), current: date.getMonth() === view.month };
  });
  const monthLabel = first.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  return <>
    <button ref={triggerRef} type="button" disabled={disabled} aria-label={ariaLabel}
      aria-haspopup="dialog" aria-expanded={open}
      onClick={() => open ? closePicker() : openPicker()}
      className={`${inputCls} flex items-center gap-2 text-left ${open ? "border-indigo-500 ring-2 ring-indigo-500/15" : ""} ${className}`}>
      <CalendarIcon aria-hidden="true" className="size-4 shrink-0 text-slate-400 dark:text-neutral-500" />
      <span className={`min-w-0 flex-1 truncate ${selected === null ? "text-slate-400 dark:text-neutral-500" : ""}`}>{triggerLabel}</span>
      <ChevronDownIcon aria-hidden="true" className={`size-4 shrink-0 text-slate-400 transition-transform duration-150 dark:text-neutral-500 ${open ? "rotate-180" : ""}`} />
    </button>
    {open && createPortal(
      <div ref={panelRef} role="dialog" aria-label={isDateTime ? "Choose date and time" : "Choose date"}
        tabIndex={-1} style={{ visibility: "hidden" }}
        className="fixed left-0 top-0 z-[75] w-[18.5rem] rounded-xl border border-slate-200 bg-white p-3 shadow-xl shadow-slate-900/10 outline-none animate-[popover-in_160ms_ease-out] motion-reduce:animate-none dark:border-neutral-700 dark:bg-neutral-900 dark:shadow-black/50">
        <div className="flex items-center justify-between gap-2">
          <button type="button" aria-label="Previous month" title="Previous month" onClick={() => shiftMonth(-1)} className={calendarButton}>
            <ChevronRightIcon aria-hidden="true" className="size-4 rotate-180" />
          </button>
          <span className="text-sm font-semibold capitalize text-slate-900 dark:text-neutral-100">{monthLabel}</span>
          <button type="button" aria-label="Next month" title="Next month" onClick={() => shiftMonth(1)} className={calendarButton}>
            <ChevronRightIcon aria-hidden="true" className="size-4" />
          </button>
        </div>
        <div className="mt-2 grid grid-cols-7 gap-0.5 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-neutral-500">
          {WEEKDAYS.map(day => <span key={day} className="py-1">{day}</span>)}
        </div>
        <div className="mt-0.5 grid grid-cols-7 gap-0.5">
          {cells.map(cell => {
            const isSelected = selected !== null && selected.year === cell.year && selected.month === cell.month && selected.day === cell.day;
            const isToday = currentDay.year === cell.year && currentDay.month === cell.month && currentDay.day === cell.day;
            const date = new Date(cell.year, cell.month, cell.day);
            return <button key={`${cell.year}-${cell.month}-${cell.day}`} type="button" aria-pressed={isSelected}
              aria-label={date.toLocaleDateString(undefined, { dateStyle: "full" })}
              onClick={() => chooseDay(cell.year, cell.month, cell.day)}
              className={`grid h-8 place-items-center rounded-lg text-xs tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
                isSelected
                  ? "bg-indigo-600 font-semibold text-white shadow-sm hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400"
                  : isToday
                    ? "font-semibold text-indigo-600 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-50 dark:text-indigo-300 dark:ring-indigo-500/40 dark:hover:bg-indigo-500/10"
                    : cell.current
                      ? "text-slate-700 hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                      : "text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:text-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-400"
              }`}>{cell.day}</button>;
          })}
        </div>
        {isDateTime && <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 dark:border-neutral-800">
          <span className="text-xs font-medium text-slate-500 dark:text-neutral-400">Time</span>
          <div className="ml-auto flex items-center gap-1">
            <label className="relative inline-flex items-center">
              <span className="sr-only">Hour</span>
              <select value={hour} onChange={event => applyTime(`${event.target.value}:${minute}`)} className={timeSelect}>
                {HOURS.map(option => <option key={option} value={option}>{option}</option>)}
              </select>
              <ChevronDownIcon aria-hidden="true" className="pointer-events-none absolute right-1.5 size-3.5 text-slate-400 dark:text-neutral-500" />
            </label>
            <span className="text-sm font-medium text-slate-400">:</span>
            <label className="relative inline-flex items-center">
              <span className="sr-only">Minute</span>
              <select value={minute} onChange={event => applyTime(`${hour}:${event.target.value}`)} className={timeSelect}>
                {MINUTES.map(option => <option key={option} value={option}>{option}</option>)}
              </select>
              <ChevronDownIcon aria-hidden="true" className="pointer-events-none absolute right-1.5 size-3.5 text-slate-400 dark:text-neutral-500" />
            </label>
          </div>
        </div>}
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-neutral-800">
          <button type="button" onClick={chooseToday}
            className="cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:text-indigo-300 dark:hover:bg-indigo-500/10">
            Today
          </button>
          {isDateTime && <button type="button" onClick={() => closePicker(true)}
            className="cursor-pointer rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60">
            Done
          </button>}
        </div>
      </div>,
      document.body,
    )}
  </>;
}
