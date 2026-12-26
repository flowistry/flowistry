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
import { ArrowUpRightIcon, CircleMinusIcon, CircleXIcon, ClockIcon, RunningIcon } from "./icons.js";
import { SWATCH_BG, StatusIcon } from "./StatusIcon.js";
import Tooltip from "./Tooltip.js";
import { apiErrorMessage, btnPrimary, btnSecondary, Loading, RUN_STATUS } from "./ui.js";

const ACTION_SECONDARY: Record<TicketStatusColor, string> = {
  slate: "border-slate-300 bg-slate-400/5 text-slate-600 dark:border-slate-600 dark:bg-slate-400/10 dark:text-slate-300",
  red: "border-red-300 bg-red-500/5 text-red-600 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300",
  orange: "border-orange-300 bg-orange-500/5 text-orange-600 dark:border-orange-500/40 dark:bg-orange-500/10 dark:text-orange-300",
  amber: "border-amber-300 bg-amber-500/5 text-amber-600 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300",
  green: "border-green-300 bg-green-500/5 text-green-700 dark:border-green-500/40 dark:bg-green-500/10 dark:text-green-300",
  teal: "border-teal-300 bg-teal-500/5 text-teal-700 dark:border-teal-500/40 dark:bg-teal-500/10 dark:text-teal-300",
  cyan: "border-cyan-300 bg-cyan-500/5 text-cyan-700 dark:border-cyan-500/40 dark:bg-cyan-500/10 dark:text-cyan-300",
  blue: "border-blue-300 bg-blue-500/5 text-blue-700 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-300",
  indigo: "border-indigo-300 bg-indigo-500/5 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/10 dark:text-indigo-300",
  violet: "border-violet-300 bg-violet-500/5 text-violet-700 dark:border-violet-500/40 dark:bg-violet-500/10 dark:text-violet-300",
  pink: "border-pink-300 bg-pink-500/5 text-pink-700 dark:border-pink-500/40 dark:bg-pink-500/10 dark:text-pink-300",
};

const ACTION_PRIMARY_HOVER: Record<TicketStatusColor, string> = {
  slate: "hover:bg-slate-500", red: "hover:bg-red-600", orange: "hover:bg-orange-600",
  amber: "hover:bg-amber-600", green: "hover:bg-green-600", teal: "hover:bg-teal-600",
  cyan: "hover:bg-cyan-600", blue: "hover:bg-blue-600", indigo: "hover:bg-indigo-600",
  violet: "hover:bg-violet-600", pink: "hover:bg-pink-600",
};

const ACTION_SECONDARY_HOVER: Record<TicketStatusColor, string> = {
  slate: "hover:border-slate-400 hover:bg-slate-400/15 dark:hover:border-slate-500 dark:hover:bg-slate-400/20",
  red: "hover:border-red-400 hover:bg-red-500/10 dark:hover:border-red-500/60 dark:hover:bg-red-500/20",
  orange: "hover:border-orange-400 hover:bg-orange-500/10 dark:hover:border-orange-500/60 dark:hover:bg-orange-500/20",
  amber: "hover:border-amber-400 hover:bg-amber-500/10 dark:hover:border-amber-500/60 dark:hover:bg-amber-500/20",
  green: "hover:border-green-400 hover:bg-green-500/10 dark:hover:border-green-500/60 dark:hover:bg-green-500/20",
  teal: "hover:border-teal-400 hover:bg-teal-500/10 dark:hover:border-teal-500/60 dark:hover:bg-teal-500/20",
  cyan: "hover:border-cyan-400 hover:bg-cyan-500/10 dark:hover:border-cyan-500/60 dark:hover:bg-cyan-500/20",
  blue: "hover:border-blue-400 hover:bg-blue-500/10 dark:hover:border-blue-500/60 dark:hover:bg-blue-500/20",
  indigo: "hover:border-indigo-400 hover:bg-indigo-500/10 dark:hover:border-indigo-500/60 dark:hover:bg-indigo-500/20",
  violet: "hover:border-violet-400 hover:bg-violet-500/10 dark:hover:border-violet-500/60 dark:hover:bg-violet-500/20",
  pink: "hover:border-pink-400 hover:bg-pink-500/10 dark:hover:border-pink-500/60 dark:hover:bg-pink-500/20",
};

export function ActionLabel({ action, interactive = false }: { action: TicketAction; interactive?: boolean }) {
  const style = action.form?.style;
  const color = action.color;
  const hover = interactive
    ? style === "primary"
      ? `${ACTION_PRIMARY_HOVER[color] ?? ACTION_PRIMARY_HOVER.slate} hover:shadow-md`
      : `${ACTION_SECONDARY_HOVER[color] ?? ACTION_SECONDARY_HOVER.slate} hover:shadow-sm`
    : "";
  return <span className={`inline-flex max-w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-[background-color,border-color,box-shadow,color] duration-200 ${style === "primary" ? `${SWATCH_BG[color]} text-white shadow-sm ${hover}` : `border ${ACTION_SECONDARY[color] ?? ACTION_SECONDARY.slate} ${hover}`}`}>
    <StatusIcon name={action.icon} color={color} className={style === "primary" ? "size-4 shrink-0 !text-white" : "size-4 shrink-0"} />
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

function LastRunBadge({ run, runPath, inMenu = false }: {
  run: NonNullable<AvailableAction["lastRun"]>; runPath: Props["runPath"]; inMenu?: boolean;
}) {
  const { icon: Icon, cls } = runBadges[run.status];
  const title = `Run #${run.number}: ${RUN_STATUS[run.status].label}`;
  const time = `${run.startedAt ? "Started" : "Queued"} ${new Date(run.startedAt ?? run.createdAt).toLocaleString()}`;
  return <Tooltip title={title} description={time} className="inline-flex shrink-0">
    <Link to={runPath(run.pipelineId, run.id)} role={inMenu ? "menuitem" : undefined} aria-label={`${title}, ${time}`}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-medium tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 ${cls}`}>
      <Icon aria-hidden="true" className={`size-3.5 ${run.status === "running" ? "motion-safe:animate-spin" : ""}`} />
      Run #{run.number}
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
            popup.style.width = `${Math.min(288, availableWidth)}px`;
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

  async function launch(action: AvailableAction, inputs: Record<string, string>, confirmed: boolean) {
    if (inFlight.current || reason || action.disabledReason) return;
    inFlight.current = true;
    setBusy(true); setError("");
    try {
      const run = await api.launchAction(ticket.number, action.id, { revision: action.revision,
        pipelineRevision: action.pipelineRevision, requestId: request.current, confirmed, values: inputs });
      setSelected(null); reload(); menu?.onClose();
      if (action.form?.openRun) navigate(runPath(run.pipelineId, run.id));
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { actions.reload(); inFlight.current = false; setBusy(false); }
  }

  function choose(action: AvailableAction) {
    request.current = crypto.randomUUID();
    setError("");
    if (!action.confirmation && action.fields.length === 0) { void launch(action, {}, false); return; }
    setValues(seedRunValues(action.fields));
    setSelected(action);
  }

  const problem = selected ? fieldsProblem(selected.fields, values) : undefined;
  const visible = list.slice(0, 3);
  function actionRow(a: AvailableAction) {
    const disabled = busy || !!reason || !!a.disabledReason;
    return <div key={a.id} className="flex max-w-full flex-col items-start gap-1">
      <div className="flex max-w-full flex-wrap items-center gap-x-2 gap-y-1">
        <button type="button"
          className="max-w-full cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-not-allowed disabled:opacity-60 dark:focus-visible:ring-offset-neutral-900"
          disabled={disabled} aria-busy={a.running}
          title={[a.description, a.pipelineName, a.disabledReason].filter(Boolean).join("\n")} onClick={() => choose(a)}>
          <ActionLabel action={a} interactive={!disabled} />
        </button>
        {a.lastRun && <LastRunBadge run={a.lastRun} runPath={runPath} />}
      </div>
      {a.disabledReason && <span className="max-w-64 text-xs text-slate-500 dark:text-neutral-400">{a.disabledReason}</span>}
    </div>;
  }
  function menuActionRow(a: AvailableAction) {
    const primary = a.form?.style === "primary";
    return <div key={a.id} className="flex items-center gap-1">
      <button type="button" role="menuitem"
        className={`group flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 disabled:cursor-not-allowed disabled:opacity-50 ${
          primary
            ? "text-indigo-700 hover:bg-indigo-50 active:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-500/15 dark:active:bg-indigo-500/20"
            : "text-slate-700 hover:bg-slate-100 hover:text-slate-950 active:bg-slate-200/70 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:hover:text-neutral-50 dark:active:bg-neutral-700/70"
        }`}
        disabled={busy || !!reason || !!a.disabledReason} aria-busy={a.running}
        title={[a.description, a.pipelineName, a.disabledReason].filter(Boolean).join("\n")} onClick={() => choose(a)}>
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
          {a.description && <span className="mt-0.5 block line-clamp-2 text-xs font-normal leading-5 text-slate-500 dark:text-neutral-400">
            {markdownSummary(a.description)}</span>}
          {a.disabledReason && <span className="mt-0.5 block text-xs leading-5 text-slate-500 dark:text-neutral-400">{a.disabledReason}</span>}
        </span>
      </button>
      {a.lastRun && <LastRunBadge run={a.lastRun} runPath={runPath} inMenu />}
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
      ? <section aria-label="Ticket actions" className="mt-4 border-t border-slate-200 pt-3 dark:border-neutral-800">{inlineContent}</section>
      : null;
  }

  return <>
    {trigger}
    {selected && <Modal title={selected.label || "Action"} width="max-w-lg" stickyFooter
      description={`Ticket #${ticket.number} — ${selected.pipelineName}${selected.source === "ticket" ? " (ticket action)" : ""}`}
      onClose={closeAction}
      footer={<><button className={btnSecondary} disabled={busy || uploading} onClick={closeAction}>Cancel</button>
        <button className={btnPrimary} disabled={busy || uploading || !!reason || !!problem}
          onClick={() => void launch(selected, submittedValues(selected.fields, values), true)}>{busy ? "Starting…" : selected.form?.submit || (selected.confirmation ? "Confirm and run" : "Run")}</button></>}>
      <div className="space-y-5 text-sm">
        {(error || actions.error) && <Alert variant="error">{error || actions.error}</Alert>}
        {reason && <p className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">{reason}</p>}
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
