import CommentBody, { markdownSummary } from "./CommentBody.js";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { autoUpdate, computePosition, flip, offset, shift, size } from "@floating-ui/dom";
import type { AvailableAction, FlowistryClient, Ticket, TicketAction, TicketStatusColor } from "@flowistry/core";
import { navigate } from "../router.js";
import { ActionFields, submittedValues, fieldsProblem } from "./ActionForm.js";
import type { ProjectFiles } from "../projectImage.js";
import { useResource } from "../useResource.js";
import Alert from "./Alert.js";
import Link from "./Link.js";
import Modal from "./Modal.js";
import { seedRunValues } from "./PipelineField.js";
import {
  ArrowUpRightIcon, BoardsIcon, CircleMinusIcon, CircleXIcon, ClockIcon, PinIcon, PinOffIcon, PlusIcon,
  PipelineIcon, RefreshIcon, RepeatIcon, RepeatOnceIcon, RunningIcon, UnlimitedIcon, ZapIcon,
} from "./icons.js";
import { SWATCH_BG, StatusIcon } from "./StatusIcon.js";
import Tooltip from "./Tooltip.js";
import { apiErrorMessage, btnPrimary, btnSecondary, Loading, RUN_STATUS } from "./ui.js";

const primaryFill: Record<TicketStatusColor, string> = {
  slate: "bg-slate-600", red: "bg-red-700", orange: "bg-orange-700", amber: "bg-amber-700",
  green: "bg-green-700", teal: "bg-teal-700", cyan: "bg-cyan-700", blue: "bg-blue-600",
  indigo: "bg-indigo-600", violet: "bg-violet-600", pink: "bg-pink-700",
};
const neutralSegment = "border border-slate-300 bg-white dark:border-neutral-700 dark:bg-neutral-800/60";
const segmentHover = "hover:bg-slate-100 active:bg-slate-200 dark:hover:bg-neutral-700/80 dark:active:bg-neutral-700";
const segmentFocus = "focus-visible:relative focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500";

type ActionBehaviorInput = Pick<TicketAction, "repeat" | "form"> & { source: AvailableAction["source"] };

function actionBehavior(action: ActionBehaviorInput) {
  const source = action.source === "ticket"
    ? {
        label: "Pipeline action",
        description: "Created for this ticket by a pipeline. It exists only on this ticket.",
        Icon: PipelineIcon,
      }
    : {
        label: "Board action",
        description: "Permanent board default available on every matching ticket.",
        Icon: BoardsIcon,
      };
  const repeat = action.repeat === "once"
    ? {
        label: "Once per ticket",
        description: "Can be started only once on this ticket.",
        Icon: RepeatOnceIcon,
      }
    : action.repeat === "once-per-creation"
      ? {
          label: "Once per action creation",
          description: "Can be started once for this action creation; creating it again makes it available again.",
          Icon: PlusIcon,
        }
      : action.repeat === "until-success"
        ? {
            label: "Until success",
            description: "Can be retried after a failed run; disabled after a successful one.",
            Icon: RefreshIcon,
          }
        : {
            label: "Unlimited",
            description: "Can be started again at any time.",
            Icon: UnlimitedIcon,
          };
  const removed = action.source === "ticket" && action.form?.removeOnSuccess === true;
  const lifecycle = removed
    ? {
        label: "Disappears after success",
        description: "This button is removed from this ticket automatically after a successful run.",
        Icon: PinOffIcon,
        warning: true,
      }
    : action.source === "ticket"
      ? {
          label: "Stays on this ticket",
          description: "This button remains on this ticket after running instead of disappearing.",
          Icon: PinIcon,
          warning: false,
        }
      : {
          label: "Stays on the board",
          description: "This button is never removed after a run and stays available to matching tickets.",
          Icon: PinIcon,
          warning: false,
        };
  return { source, repeat, lifecycle };
}

function ActionBehaviorIcons({ action, chipClass }: { action: ActionBehaviorInput; chipClass: string }) {
  const behavior = actionBehavior(action);
  const SourceIcon = behavior.source.Icon;
  const RepeatIcon = behavior.repeat.Icon;
  return <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200/80 bg-slate-50/70 p-1 dark:border-neutral-700 dark:bg-neutral-800/60">
    <Tooltip title={behavior.source.label} description={behavior.source.description}>
      <span tabIndex={0} role="img" aria-label={`${behavior.source.label}: ${behavior.source.description}`}
        className={`grid size-5 cursor-help place-items-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${chipClass}`}>
        <SourceIcon aria-hidden="true" className="size-3" />
      </span>
    </Tooltip>
    <Tooltip title={behavior.repeat.label} description={behavior.repeat.description}>
      <span tabIndex={0} role="img" aria-label={`${behavior.repeat.label}: ${behavior.repeat.description}`}
        className={`grid size-5 cursor-help place-items-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${chipClass}`}>
        <RepeatIcon aria-hidden="true" className="size-3" />
      </span>
    </Tooltip>
  </span>;
}

function ActionBehaviorBar({ action }: { action: AvailableAction }) {
  const behavior = actionBehavior(action);
  const neutralChip = "border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-100";
  const items = [
    {
      ...behavior.source,
      tone: action.source === "ticket"
        ? "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/20"
        : neutralChip,
    },
    { ...behavior.repeat, tone: neutralChip },
    {
      ...behavior.lifecycle,
      tone: behavior.lifecycle.warning
        ? "border-amber-300/70 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/15"
        : neutralChip,
    },
  ];
  return <section aria-label="Button behavior" className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-900/50">
    <h3 className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">Button behavior</h3>
    <div className="flex items-center gap-1.5">
      {items.map(({ label, description, Icon, tone }) => <Tooltip key={label} title={label} description={description}>
        <span tabIndex={0} role="img" aria-label={`${label}: ${description}`}
          className={`grid size-7 cursor-help place-items-center rounded-full border shadow-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${tone}`}>
          <Icon aria-hidden="true" className="size-3.5" />
        </span>
      </Tooltip>)}
    </div>
  </section>;
}

function ActionBehaviorSegment({ action, trailing }: { action: AvailableAction; trailing: boolean }) {
  const behavior = actionBehavior(action);
  const SourceIcon = behavior.source.Icon;
  const RepeatIcon = behavior.repeat.Icon;
  const sourceChip = action.source === "ticket"
    ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
    : "bg-slate-200/80 text-slate-600 dark:bg-neutral-700 dark:text-neutral-300";
  const neutralChip = "bg-slate-200/80 text-slate-600 dark:bg-neutral-700 dark:text-neutral-300";
  return <span className={`inline-flex h-9 shrink-0 items-center gap-1 border border-slate-300 bg-slate-50 px-2 dark:border-neutral-700 dark:bg-neutral-800/60 ${
    trailing ? "rounded-r-lg" : "border-r-0"
  }`}>
    <Tooltip title={behavior.source.label} description={behavior.source.description}>
      <span tabIndex={0} role="img" aria-label={`${behavior.source.label}: ${behavior.source.description}`}
        className={`grid size-5 cursor-help place-items-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${sourceChip}`}>
        <SourceIcon aria-hidden="true" className="size-3" />
      </span>
    </Tooltip>
    <Tooltip title={behavior.repeat.label} description={behavior.repeat.description}>
      <span tabIndex={0} role="img" aria-label={`${behavior.repeat.label}: ${behavior.repeat.description}`}
        className={`grid size-5 cursor-help place-items-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${neutralChip}`}>
        <RepeatIcon aria-hidden="true" className="size-3" />
      </span>
    </Tooltip>
  </span>;
}

export function ActionLabel({ action, interactive = false, split = false, source }: {
  action: TicketAction; interactive?: boolean; split?: boolean; source?: AvailableAction["source"] | undefined;
}) {
  const primary = action.form?.style === "primary";
  const ticketSource = source === "ticket";
  const tone = primary
    ? `${primaryFill[action.color]} text-white ${interactive ? "hover:brightness-95 active:brightness-90" : ""} ${ticketSource ? "border border-dashed border-white/45" : ""}`
    : `${ticketSource
        ? "border border-dashed border-slate-400 bg-white text-slate-800 dark:border-neutral-500 dark:bg-neutral-800/60"
        : `${neutralSegment} text-slate-800 dark:text-neutral-100`} ${interactive ? segmentHover : ""}`;
  return <span className={`inline-flex h-9 max-w-full items-center gap-2 px-3 text-sm font-medium transition-[background-color,filter] duration-150 ${
    split ? "rounded-l-lg border-r-0" : "rounded-lg"
  } ${tone}`}>
    <StatusIcon name={action.icon} color={action.color} className={`size-4 shrink-0 ${primary ? "!text-white" : ""}`} />
    <span className="truncate">{action.label || "Action"}</span>
  </span>;
}

interface Props {
  api: ReturnType<FlowistryClient["tickets"]>; files: ProjectFiles; ticket: Ticket;
  runPath: (pipelineId: string, runId: string) => string;
  reload: () => void; blocked?: string;
  /** Board mode: show the actions as a context menu anchored to the trigger button. */
  menu?: { anchor: HTMLElement; onClose: () => void };
}

const neutralBadge = "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-neutral-300 dark:hover:bg-white/10";
const runBadges = {
  succeeded: { icon: RUN_STATUS.succeeded.icon, cls: "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-400 dark:hover:bg-emerald-500/20" },
  failed: { icon: CircleXIcon, cls: "bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-500/10 dark:text-red-400 dark:hover:bg-red-500/20" },
  running: { icon: RunningIcon, cls: "bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-400 dark:hover:bg-amber-500/20" },
  interrupted: { icon: RUN_STATUS.interrupted.icon, cls: "bg-orange-50 text-orange-800 hover:bg-orange-100 dark:bg-orange-500/10 dark:text-orange-400 dark:hover:bg-orange-500/20" },
  queued: { icon: ClockIcon, cls: neutralBadge },
  cancelled: { icon: CircleMinusIcon, cls: neutralBadge },
};

function LastRunLink({ run, runPath, inMenu = false }: {
  run: NonNullable<AvailableAction["lastRun"]>; runPath: Props["runPath"]; inMenu?: boolean;
}) {
  const { icon: Icon, cls } = runBadges[run.status];
  const status = RUN_STATUS[run.status];
  const title = `Run #${run.number}: ${status.label}`;
  const time = `${run.startedAt ? "Started" : "Queued"} ${new Date(run.startedAt ?? run.createdAt).toLocaleString()}`;
  return <Tooltip title={title} description={time} className="inline-flex shrink-0">
    <Link to={runPath(run.pipelineId, run.id)} role={inMenu ? "menuitem" : undefined} aria-label={`${title}, ${time}`}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 text-xs font-medium tabular-nums transition-colors duration-150 ${segmentFocus} ${
        inMenu ? `rounded-full py-1.5 ${cls}` : `h-9 rounded-r-lg text-slate-600 dark:text-neutral-300 ${neutralSegment} ${segmentHover}`
      }`}>
      <Icon aria-hidden="true" className={`size-3.5 ${inMenu ? "" : status.cls} ${status.spin ? "motion-safe:animate-spin" : ""}`} />
      {inMenu ? "Run " : ""}#{run.number}
      <ArrowUpRightIcon aria-hidden="true" className="-ml-0.5 size-3 opacity-75" />
    </Link>
  </Tooltip>;
}

/** Floating menu anchored to a board card's actions button, styled like the canvas context menu. */
function ActionMenu({ anchor, onClose, label, children }: {
  anchor: HTMLElement; onClose: () => void; label: string; children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState(false);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    function outside(event: PointerEvent) {
      const target = event.target as Node | null;
      if (panel.current?.contains(target) || anchor.contains(target)) return;
      close.current();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); close.current(); }
    }
    const onBlur = () => close.current();
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, [anchor]);
  useLayoutEffect(() => {
    const popup = panel.current;
    if (!popup) return;
    return autoUpdate(anchor, popup, () => {
      if (!anchor.isConnected) { close.current(); return; }
      void computePosition(anchor, popup, {
        strategy: "fixed", placement: "bottom-end",
        middleware: [
          offset(6), flip({ padding: 8 }), shift({ padding: 8 }),
          size({ padding: 8, apply({ availableHeight, availableWidth }) {
            popup.style.width = `${Math.min(384, availableWidth)}px`;
            popup.style.maxHeight = `${Math.max(0, Math.min(420, availableHeight))}px`;
          } }),
        ],
      }).then(({ x, y }) => {
        if (panel.current !== popup) return;
        popup.style.left = `${x}px`;
        popup.style.top = `${y}px`;
        if (popup.style.visibility !== "visible") {
          popup.style.visibility = "visible";
          setPlaced(true);
          popup.focus({ preventScroll: true });
        }
      });
    });
  }, [anchor]);
  return createPortal(
    <div ref={panel} role="menu" aria-label={label} tabIndex={-1} style={{ visibility: "hidden" }}
      onKeyDown={e => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const items = Array.from(panel.current?.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]") ?? []);
        if (!items.length) return;
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next = index === -1
          ? (e.key === "ArrowDown" ? 0 : items.length - 1)
          : (index + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      }}
      className={`fixed left-0 top-0 z-50 origin-top-right overflow-y-auto overscroll-contain rounded-xl border border-slate-200/90 bg-white p-1.5 text-sm shadow-[0_18px_44px_-16px_rgba(15,23,42,0.35)] ring-1 ring-black/5 outline-none dark:border-neutral-700 dark:bg-neutral-900 dark:shadow-[0_20px_50px_-18px_rgba(0,0,0,0.7)] dark:ring-white/5 ${placed ? "animate-[popover-in_160ms_ease-out] motion-reduce:animate-none" : ""}`}>
      {children}
    </div>,
    document.body,
  );
}

export function TicketActions({ api, files, ticket, runPath, reload, menu, blocked }: Props) {
  const actions = useResource(() => api.actions(ticket.number), [api, ticket]);
  const [selected, setSelected] = useState<AvailableAction | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const request = useRef("");
  const inFlight = useRef(false);
  const list = actions.data ?? [];
  const reason = blocked || (ticket.lockedBy ? "Ticket locked by a running pipeline." : "");
  const running = list.some(a => a.running);
  useEffect(() => {
    if (!running || (!menu && ticket.activeRun)) return;
    const timer = window.setInterval(actions.reload, 2500);
    return () => window.clearInterval(timer);
  }, [running, !!menu, ticket.activeRun, actions.reload]);

  function closeAction() {
    if (busy || uploading) return;
    setSelected(null);
    setError("");
  }

  function closeMenu() {
    if (busy || uploading) return;
    menu?.onClose();
  }

  async function launch(action: AvailableAction, inputs: Record<string, string>) {
    if (inFlight.current || reason || action.disabledReason) return;
    inFlight.current = true;
    setBusy(true); setError("");
    try {
      const run = await api.launchAction(ticket.number, action.id, { revision: action.revision,
        pipelineRevision: action.pipelineRevision, requestId: request.current, confirmed: true, values: inputs });
      setSelected(null); reload(); menu?.onClose();
      if (action.form?.openRun) navigate(runPath(run.pipelineId, run.id));
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { actions.reload(); inFlight.current = false; setBusy(false); }
  }

  function choose(action: AvailableAction) {
    request.current = crypto.randomUUID();
    setError("");
    setValues(seedRunValues(action.fields));
    setSelected(action);
  }

  const problem = selected ? fieldsProblem(selected.fields, values) : undefined;
  const visible = list.slice(0, 3);
  function actionInfo(a: AvailableAction) {
    const behavior = actionBehavior(a);
    return [a.description, a.pipelineName,
      `${behavior.source.label}: ${behavior.source.description}`,
      `${behavior.repeat.label}: ${behavior.repeat.description}`,
      `${behavior.lifecycle.label}: ${behavior.lifecycle.description}`].filter(Boolean).join("\n");
  }
  function actionTitle(a: AvailableAction) {
    return [a.label, actionInfo(a), a.disabledReason].filter(Boolean).join("\n");
  }
  function actionRow(a: AvailableAction) {
    const disabled = busy || !!reason || !!a.disabledReason;
    const button = <button type="button"
      className={`inline-flex min-w-0 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${a.disabledReason ? "pointer-events-none" : ""} ${segmentFocus} rounded-l-lg`}
      disabled={disabled} aria-busy={a.running}
      title={a.disabledReason ? undefined : actionTitle(a)} onClick={() => choose(a)}>
      <ActionLabel action={a} source={a.source} interactive={!disabled} split />
    </button>;
    return <div key={a.id} className="flex max-w-full flex-col items-start gap-1">
      <div className="inline-flex max-w-full rounded-lg shadow-xs">
        {a.disabledReason
          ? <Tooltip title={a.disabledReason} className="inline-flex min-w-0 max-w-full cursor-not-allowed">
              {button}
            </Tooltip>
          : button}
        <ActionBehaviorSegment action={a} trailing={!a.lastRun} />
        {a.lastRun && <LastRunLink run={a.lastRun} runPath={runPath} />}
      </div>
    </div>;
  }
  function menuActionRow(a: AvailableAction) {
    const primary = a.form?.style === "primary";
    const disabled = busy || !!reason || !!a.disabledReason;
    const button = <button type="button" role="menuitem"
      className={`group flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 disabled:cursor-not-allowed disabled:opacity-50 ${
        a.source === "ticket" ? "border-dashed border-slate-300/80 dark:border-neutral-700" : "border-transparent"
      } ${a.disabledReason ? "pointer-events-none" : ""} ${
        primary
          ? "text-indigo-700 hover:bg-indigo-50 active:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-500/15 dark:active:bg-indigo-500/20"
          : "text-slate-700 hover:bg-slate-100 hover:text-slate-950 active:bg-slate-200/70 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:hover:text-neutral-50 dark:active:bg-neutral-700/70"
      }`}
      disabled={disabled} aria-busy={a.running}
      title={a.disabledReason ? undefined : actionTitle(a)} onClick={() => choose(a)}>
      <span className={`mt-0.5 grid size-7 shrink-0 place-items-center rounded-md transition-colors ${
        primary ? `${SWATCH_BG[a.color]} text-white` : "bg-slate-100 group-hover:bg-white dark:bg-neutral-800 dark:group-hover:bg-neutral-700"
      }`}>
        <StatusIcon name={a.icon} color={a.color} className={`size-4 ${primary ? "!text-white" : ""}`} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{a.label || "Action"}</span>
          {a.running && !a.lastRun && <RunningIcon aria-hidden="true" className="size-3.5 shrink-0 text-amber-500 motion-safe:animate-spin" />}
        </span>
        {a.description && <span className="mt-0.5 line-clamp-2 text-xs font-normal leading-5 text-slate-500 dark:text-neutral-400">
          {markdownSummary(a.description)}</span>}
      </span>
    </button>;
    return <div key={a.id} className="flex items-center gap-1">
      {a.disabledReason
        ? <Tooltip title={a.disabledReason} className="flex min-w-0 flex-1 cursor-not-allowed">
            {button}
          </Tooltip>
        : button}
      <ActionBehaviorIcons action={a} chipClass={primary
        ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
        : "bg-slate-200/80 text-slate-600 dark:bg-neutral-800 dark:text-neutral-300"} />
      {a.lastRun && <LastRunLink run={a.lastRun} runPath={runPath} inMenu />}
    </div>;
  }
  const messages = <>
    {(error || actions.error) && <Alert variant="error">{error || actions.error}</Alert>}
    {!actions.data && !actions.error && <Loading label="Loading actions…" />}
    {actions.data && !list.length && <p className="text-sm text-slate-500 dark:text-neutral-400">No matching actions.</p>}
    {reason && <p className="text-xs text-slate-500 dark:text-neutral-400">{reason}</p>}
  </>;
  const inlineContent = <div className="space-y-2">
    {(error || actions.error) && !selected && <Alert variant="error">{error || actions.error}</Alert>}
    {!actions.data && !actions.error && <Loading label="Loading actions…" />}
    {actions.data && !list.length && <p className="text-sm">No matching actions.</p>}
    {reason && <p className="text-xs text-slate-500 dark:text-neutral-400">{reason}</p>}
    <div className="flex flex-wrap items-start gap-3">
      {(expanded ? list : visible).map(actionRow)}
      {list.length > visible.length && <button className={btnSecondary} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Show less" : `+${list.length - visible.length} more`}</button>}
    </div>
  </div>;
  const menuContent = <div className="space-y-1">{messages}
    {list.map(menuActionRow)}
  </div>;

  let trigger: ReactNode;
  if (menu) {
    trigger = selected === null
      ? <ActionMenu anchor={menu.anchor} label={`Actions for ticket #${ticket.number}`} onClose={closeMenu}>{menuContent}</ActionMenu>
      : null;
  } else {
    trigger = list.length || error || actions.error
      ? <section aria-labelledby="ticket-actions-heading" className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="ticket-actions-heading" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
              <ZapIcon aria-hidden="true" className="size-4 text-indigo-600 dark:text-indigo-400" />
              Actions
            </h2>
          </div>
          <div className="mt-3">{inlineContent}</div>
        </section>
      : null;
  }

  return <>
    {trigger}
    {selected && <Modal title={selected.label || "Action"} width="max-w-2xl" stickyFooter
      description={`Ticket #${ticket.number} — ${selected.pipelineName}`}
      onClose={closeAction}
      footer={<><button className={btnSecondary} disabled={busy || uploading} onClick={closeAction}>Cancel</button>
        <button className={btnPrimary} disabled={busy || uploading || !!reason || !!problem}
          onClick={() => void launch(selected, submittedValues(selected.fields, values))}>{busy ? "Starting…" : selected.form?.submit || "Confirm and run"}</button></>}>
      <div className="space-y-5 text-sm">
        {(error || actions.error) && <Alert variant="error">{error || actions.error}</Alert>}
        {reason && <p className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">{reason}</p>}
        <ActionBehaviorBar action={selected} />
        {selected.description && <section aria-label="Description" className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-neutral-800 dark:bg-neutral-900/50">
          <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">Description</h3>
          <CommentBody text={selected.description} />
        </section>}
        {selected.fields.length > 0 && <section aria-label="Pipeline inputs" className="space-y-3">
          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">Pipeline inputs</h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">Values passed to {selected.pipelineName}.</p>
          </div>
          <ActionFields fields={selected.fields} values={values} setValues={setValues} files={files}
            disabled={busy} onUploading={setUploading} />
          {problem && <p className="text-xs text-amber-600 dark:text-amber-400">{problem}</p>}
        </section>}
        {selected.confirmation && <section aria-label="Confirmation" className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-3.5">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">Before running</h3>
          <p className="mt-1.5 whitespace-pre-wrap break-words text-amber-900 dark:text-amber-100">{selected.confirmation}</p>
        </section>}
      </div>
    </Modal>}
  </>;
}
