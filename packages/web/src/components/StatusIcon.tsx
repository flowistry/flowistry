import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import { ticketStatusColors, ticketStatusIcons, type TicketStatusColor,
  type TicketStatusIcon } from "@flowistry/core";
import {
  ArchiveIcon, BoardsIcon, BookOpenIcon, BugIcon, CheckCheckIcon, CircleDashedIcon, CircleDotIcon, CirclePauseIcon,
  CirclePlayIcon, CircleXIcon, ClipboardCheckIcon, EyeIcon, FileTextIcon, FlagIcon, FlaskIcon, GaugeIcon,
  HourglassIcon, LightbulbIcon, MicroscopeIcon, PackageIcon, PencilRulerIcon, RocketIcon, SearchIcon,
  SendIcon, ShieldCheckIcon, SparklesIcon, StarIcon, SuccessIcon, TimerIcon, ZapIcon,
} from "./icons.js";

/** Maps the core icon vocabulary to components; keys must cover `ticketStatusIcons`. */
const STATUS_ICONS: Record<TicketStatusIcon, LucideIcon> = {
  kanban: BoardsIcon,
  "circle-dashed": CircleDashedIcon,
  "circle-dot": CircleDotIcon,
  "circle-play": CirclePlayIcon,
  "circle-pause": CirclePauseIcon,
  "circle-check": SuccessIcon,
  "circle-x": CircleXIcon,
  rocket: RocketIcon,
  eye: EyeIcon,
  hourglass: HourglassIcon,
  archive: ArchiveIcon,
  flag: FlagIcon,
  zap: ZapIcon,
  star: StarIcon,
  search: SearchIcon,
  microscope: MicroscopeIcon,
  flask: FlaskIcon,
  lightbulb: LightbulbIcon,
  book: BookOpenIcon,
  "clipboard-check": ClipboardCheckIcon,
  "pencil-ruler": PencilRulerIcon,
  "file-text": FileTextIcon,
  timer: TimerIcon,
  send: SendIcon,
  package: PackageIcon,
  "shield-check": ShieldCheckIcon,
  sparkles: SparklesIcon,
  bug: BugIcon,
  gauge: GaugeIcon,
  "check-check": CheckCheckIcon,
};

/** Fixed palette; names map to core's `ticketStatusColors`. */
const COLOR_TEXT: Record<TicketStatusColor, string> = {
  slate: "text-slate-500 dark:text-slate-400",
  red: "text-red-500 dark:text-red-400",
  orange: "text-orange-500 dark:text-orange-400",
  amber: "text-amber-500 dark:text-amber-400",
  green: "text-green-600 dark:text-green-400",
  teal: "text-teal-500 dark:text-teal-400",
  cyan: "text-cyan-500 dark:text-cyan-400",
  blue: "text-blue-500 dark:text-blue-400",
  indigo: "text-indigo-500 dark:text-indigo-400",
  violet: "text-violet-500 dark:text-violet-400",
  pink: "text-pink-500 dark:text-pink-400",
};

export const SWATCH_BG: Record<TicketStatusColor, string> = {
  slate: "bg-slate-400", red: "bg-red-500", orange: "bg-orange-500", amber: "bg-amber-500",
  green: "bg-green-500", teal: "bg-teal-500", cyan: "bg-cyan-500", blue: "bg-blue-500",
  indigo: "bg-indigo-500", violet: "bg-violet-500", pink: "bg-pink-500",
};

export function statusTextClass(color: TicketStatusColor): string {
  return COLOR_TEXT[color] ?? COLOR_TEXT.slate;
}

/** Soft chip (pill) styling per palette name; used for ticket types. */
const CHIP: Record<TicketStatusColor, string> = {
  slate: "bg-slate-100 text-slate-600 dark:bg-neutral-800 dark:text-neutral-300",
  red: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300",
  orange: "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
  green: "bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300",
  teal: "bg-teal-50 text-teal-700 dark:bg-teal-500/10 dark:text-teal-300",
  cyan: "bg-cyan-50 text-cyan-700 dark:bg-cyan-500/10 dark:text-cyan-300",
  blue: "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300",
  indigo: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300",
  violet: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300",
  pink: "bg-pink-50 text-pink-700 dark:bg-pink-500/10 dark:text-pink-300",
};

export function statusChipClass(color: TicketStatusColor): string {
  return CHIP[color] ?? CHIP.slate;
}

export function StatusIcon({ name, color, className = "size-4" }: {
  name: TicketStatusIcon; color: TicketStatusColor; className?: string;
}) {
  const Icon = STATUS_ICONS[name] ?? CircleDashedIcon;
  return <Icon aria-hidden="true" className={`${className} ${statusTextClass(color)}`} />;
}

const PICKER_WIDTH = 224;

/** Button opening a popover with the icon grid and a color swatch row. */
export function StatusStylePicker({ name, color, disabled, label = "Choose column icon and color", onChange }: {
  name: TicketStatusIcon; color: TicketStatusColor; disabled: boolean; label?: string;
  onChange: (patch: { icon?: TicketStatusIcon; color?: TicketStatusColor }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const popover = useRef<HTMLDivElement>(null);

  function toggle() {
    if (open) { setOpen(false); return; }
    const rect = root.current?.getBoundingClientRect();
    if (rect === undefined) return;
    const margin = 8;
    setQuery("");
    const height = 292;
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - PICKER_WIDTH - margin));
    const openUp = rect.bottom + 4 + height > window.innerHeight - margin &&
      rect.top - 4 - height > margin;
    setPos(openUp
      ? { left, bottom: window.innerHeight - rect.top + 4 }
      : { left, top: rect.bottom + 4 });
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!root.current?.contains(target) && !popover.current?.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const close = (e: Event) => { if (!(e.target instanceof Node) || !popover.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  return <div ref={root} className="relative shrink-0">
    <button type="button" aria-label={label} aria-expanded={open} disabled={disabled}
      onClick={toggle}
      className="grid size-8 cursor-pointer place-items-center rounded-md border border-transparent hover:border-slate-200 hover:bg-slate-100 disabled:cursor-default dark:hover:border-neutral-700 dark:hover:bg-neutral-800">
      <StatusIcon name={name} color={color} />
    </button>
    {open && pos !== null && createPortal(
      <div ref={popover}
        style={{ left: pos.left, ...(pos.top !== undefined ? { top: pos.top } : { bottom: pos.bottom }) }}
        className="fixed z-[80] max-h-[80vh] w-56 overflow-auto rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg dark:border-neutral-700 dark:bg-neutral-900">
        <input className="mb-1 w-full rounded-md bg-slate-100 px-2 py-1.5 text-xs dark:bg-neutral-800" placeholder="Search icons"
          aria-label="Search icons" value={query} onChange={e => setQuery(e.target.value)} />
        <div className="grid grid-cols-6 gap-0.5">
          {ticketStatusIcons.filter(n => n.includes(query.toLowerCase().trim().replaceAll(" ", "-"))).map(n => {
            const Icon = STATUS_ICONS[n];
            return <button key={n} type="button" aria-label={n.replace(/-/g, " ")} aria-pressed={n === name}
              onClick={() => onChange({ icon: n })}
              className={`grid size-8 cursor-pointer place-items-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-neutral-300 dark:hover:bg-neutral-800 ${
                n === name ? "bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-400" : ""}`}>
              <Icon aria-hidden="true" className="size-4" />
            </button>;
          })}
        </div>
        <div className="mt-1.5 grid grid-cols-6 gap-0.5 border-t border-slate-100 pt-1.5 dark:border-neutral-800">
          {ticketStatusColors.map(c => <button key={c} type="button"
            aria-label={c} aria-pressed={c === color} title={c}
            onClick={() => { onChange({ color: c }); setOpen(false); }}
            className={`grid size-6 cursor-pointer place-items-center rounded-md hover:bg-slate-100 dark:hover:bg-neutral-800 ${
              c === color ? "ring-2 ring-indigo-400" : ""}`}>
            <span aria-hidden="true" className={`size-3 rounded-full ${SWATCH_BG[c]}`} />
          </button>)}
        </div>
      </div>,
      document.body,
    )}
  </div>;
}
