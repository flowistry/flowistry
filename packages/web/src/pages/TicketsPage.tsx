import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { grants, ownsTicket, TICKET_EVENT_LABELS, type AuthContext, type FlowistryClient,
  type Organization, type Project, type Ticket, type TicketLock, type TicketRun, type TicketStatus, type TicketType } from "@flowistry/core";
import { paths, navigate } from "../router.js";
import { appliesTo, DEFAULT_FIELD_GROUP, validFieldValue, type FieldDefinition } from "@flowistry/core";
import { Artifacts, TicketFields } from "../components/TicketHandoff.js";
import { TicketCode } from "./ReviewsPage.js";
import TicketApprovals from "../components/TicketApprovals.js";
import { TicketActions } from "../components/TicketActions.js";
import { TicketTokenUsage } from "../components/RunTokenUsage.js";
import { displayValue, FieldInputs, parseDraft, parseFieldDraftRaw, ReferenceProvider, type Draft } from "../components/FieldInputs.js";
import { FieldValue } from "../components/FieldValue.js";
import { useResource } from "../useResource.js";
import CommentBody from "../components/CommentBody.js";
import MarkdownEditor from "../components/MarkdownEditor.js";
import { DESCRIPTION_LIMIT, useDescriptionImages } from "../components/useDescriptionImages.js";
import { cleanupRemovedProjectImages, projectImageUrls, type ProjectFiles } from "../projectImage.js";
import Link from "../components/Link.js";
import Alert from "../components/Alert.js";
import PageHeader from "../components/PageHeader.js";
import Modal from "../components/Modal.js";
import { StatusIcon, statusChipClass } from "../components/StatusIcon.js";
import { IconSelect } from "../components/IconSelect.js";
import { ZapIcon, BoardsIcon, ChevronRightIcon, ClipboardCheckIcon, PipelineIcon, PlusIcon, RenameIcon, SaveIcon, RunningIcon, SettingsIcon, TrashIcon, XIcon } from "../components/icons.js";
import { apiErrorMessage, btnDanger, btnDangerSolid, btnPrimary, btnSecondary, formatRelative, inputCls, Loading,
  RUN_STATUS, runDuration, runStatusIconCls } from "../components/ui.js";

const TicketComments = lazy(() => import("../components/TicketComments.js"));

type Api = ReturnType<FlowistryClient["tickets"]>;
type BoardsApi = ReturnType<FlowistryClient["boards"]>;
interface Props {
  client: FlowistryClient; ctx: AuthContext; org: Organization; project: Project;
  ticketNumber: number | undefined; boardId?: string | undefined;
}

/** Board types are per-board data; this is all a card needs to paint one. */
const typeChip = (type: TicketType | undefined) => type === undefined
  ? <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">—</span>
  : <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${statusChipClass(type.color)}`}>
    <StatusIcon name={type.icon} color={type.color} className="size-3 shrink-0" />{type.name}
  </span>;

export default function TicketsPage({ client, ctx, org, project, ticketNumber, boardId }: Props) {
  const api = useMemo(() => client.tickets(org.slug, project.id), [client, org.slug, project.slug]);
  const boardsApi = useMemo(() => client.boards(org.slug, project.id), [client, org.slug, project.slug]);
  const canWrite = grants(ctx.permissions, "project:write");
  const canDispatch = grants(ctx.permissions, "task:dispatch");
  return <ReferenceProvider client={client} ctx={ctx} org={org.slug} project={project.id}>
    {ticketNumber !== undefined
      ? <TicketDetail ctx={ctx} client={client} canDispatch={canDispatch} key={`${project.id}:${ticketNumber}`} api={api} org={org} project={project} ticketNumber={ticketNumber} canWrite={canWrite}
          currentUserId={ctx.user.id} files={client.files(org.slug, project.id)} />
      : boardId !== undefined ? <BoardView client={client} key={boardId} canDispatch={canDispatch} files={client.files(org.slug, project.id)} api={api} boardsApi={boardsApi} org={org} project={project} boardId={boardId} canWrite={canWrite} />
      : <BoardRedirect boardsApi={boardsApi} org={org} project={project} />}
  </ReferenceProvider>;
}

/** Boards have no general index page: /boards resolves to the project's first board. */
function BoardRedirect({ boardsApi, org, project }: {
  boardsApi: BoardsApi; org: Organization; project: Project;
}) {
  const boards = useResource(boardsApi.list, [boardsApi]);
  useEffect(() => {
    const first = boards.data?.[0];
    if (first !== undefined) {
      navigate(paths.board(org.slug, project.productSlug, project.slug, first.id), { replace: true });
    }
  }, [boards.data, org.slug, project.productSlug, project.slug]);
  if (boards.error !== null) return <div className="p-6"><Alert variant="error">{boards.error}</Alert></div>;
  return <Loading label="Opening board…" />;
}

function BoardView({ client, canDispatch, api, boardsApi, org, project, boardId, canWrite, files }: {
  client: FlowistryClient; canDispatch: boolean; files: ProjectFiles;
  api: Api; boardsApi: BoardsApi; org: Organization; project: Project; boardId: string; canWrite: boolean;
}) {
  const board = useResource(boardsApi.list, [boardsApi]).data?.find(entry => entry.id === boardId);
  const statuses = useResource(() => api.statuses(boardId), [api, boardId]);
  const types = useResource(() => api.types(boardId), [api, boardId]);
  const list = useResource(() => api.list(boardId), [api, boardId]);
  const settings = useResource(api.fieldSettings, [api]);
  // Column that the create dialog is opened from; its status is preselected.
  const [creatingFor, setCreatingFor] = useState<string | null>(null);
  const [createGroup, setCreateGroup] = useState("");
  // A group's "+" on the project settings page deep-links here with ?newTicket=1&group=…
  const [pendingCreateGroup, setPendingCreateGroup] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("newTicket") === "1" ? (params.get("group") ?? "") : null;
  });
  // A drop moves the card at once and the PATCH follows; fresh server data rules again.
  const [moves, setMoves] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [dragged, setDragged] = useState<{ ticket: Ticket; from: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [actionMenu, setActionMenu] = useState<{ number: number; anchor: HTMLElement } | null>(null);
  const subject = actionMenu ? list.data?.find(t => t.number === actionMenu.number) : undefined;
  const [moveError, setMoveError] = useState("");
  const error = statuses.error ?? types.error ?? list.error ?? (moveError === "" ? null : moveError);

  useEffect(() => { setMoves({}); }, [list.data]);

  useEffect(() => {
    if (pendingCreateGroup === null || statuses.data === undefined) return;
    setCreatingFor(statuses.data[0]?.id ?? "");
    setCreateGroup(pendingCreateGroup);
    setPendingCreateGroup(null);
    window.history.replaceState(null, "", paths.board(org.slug, project.productSlug, project.slug, boardId));
  }, [pendingCreateGroup, statuses.data, org.slug, project.productSlug, project.slug, boardId]);

  useEffect(() => {
    window.addEventListener("focus", list.reload);
    return () => window.removeEventListener("focus", list.reload);
  }, [list.reload]);

  // While any card has an active or locking run, keep the board in step with it: badges on, badges off.
  const active = list.data?.some(ticket => ticket.lockedBy != null || ticket.activeRun != null) ?? false;
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => { if (!document.hidden) list.reload(); }, 2000);
    return () => window.clearTimeout(timer);
  }, [active, list.data, list.reload]);

  async function moveCard(ticket: Ticket, from: string, statusId: string) {
    setDragged(null);
    setOver(null);
    if (from === statusId) return;
    setMoves(m => ({ ...m, [ticket.id]: statusId }));
    setSaving(ticket.id);
    setMoveError("");
    try {
      await api.update(ticket.number, { statusId });
      list.reload();
    } catch (err) {
      setMoves(m => ({ ...m, [ticket.id]: from }));
      setMoveError(apiErrorMessage(err));
      list.reload();
    } finally {
      setSaving(null);
    }
  }

  return <>
    <PageHeader icon={BoardsIcon}
      crumbs={[{ label: org.name, to: paths.org(org.slug) }, { label: "Products", to: paths.org(org.slug, "projects") }, { label: project.productName, to: paths.product(org.slug, project.productSlug) },
        { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) },
        { label: board?.name ?? "Board" }]}
      title={board?.name ?? "Board"}
      subtitle={board?.description.trim()
        ? board.description
        : canWrite ? `Work items for ${project.name}. Drag a card to change its column.` : `Work items for ${project.name}.`}
      actions={<div className="flex flex-wrap items-center gap-2">
        <Link to={paths.boardSettings(org.slug, project.productSlug, project.slug, boardId)} className={btnSecondary}>
          <SettingsIcon aria-hidden="true" className="size-4" />Board settings
        </Link>
        {canWrite && <button className={btnPrimary} onClick={() => { setCreateGroup(""); setCreatingFor(statuses.data?.[0]?.id ?? ""); }}>
          <PlusIcon aria-hidden="true" className="size-4" />New ticket
        </button>}
      </div>} />
    <div className="flex gap-4 overflow-x-auto px-4 py-6 sm:px-8">
      {error !== null && <Alert variant="error">{error}</Alert>}
      {(!statuses.data) && error === null && <Loading label="Loading board…" />}
      {statuses.data?.map(status => {
        const items = (list.data ?? []).filter(t => (moves[t.id] ?? t.statusId) === status.id);
        const droppable = canWrite && dragged !== null && dragged.from !== status.id;
        return <section key={status.id} aria-label={status.name}
          onDragOver={droppable ? e => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            setOver(current => (current === status.id ? current : status.id));
          } : undefined}
          onDragLeave={over === status.id ? e => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
          } : undefined}
          onDrop={droppable ? e => {
            e.preventDefault();
            if (dragged !== null) void moveCard(dragged.ticket, dragged.from, status.id);
          } : undefined}
          className={`flex w-72 shrink-0 flex-col rounded-xl border transition-colors ${
            droppable && over === status.id
              ? "border-indigo-400 bg-indigo-50 dark:border-indigo-500/60 dark:bg-indigo-500/10"
              : "border-slate-300/80 bg-slate-200/45 shadow-xs dark:border-neutral-800 dark:bg-neutral-900/60 dark:shadow-none"}`}>
          <header className="flex items-center gap-2 px-4 py-3">
            <StatusIcon name={status.icon} color={status.color} />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">{status.name}</h2>
            <div className="ml-auto flex items-center gap-1.5">
              <span className="text-xs tabular-nums text-slate-500 dark:text-neutral-400">{items.length}</span>
              {canWrite && <button
                type="button"
                aria-label={`New ticket in ${status.name}`}
                title={`New ticket in ${status.name}`}
                onClick={() => { setCreateGroup(""); setCreatingFor(status.id); }}
                className="grid size-6 place-items-center rounded-md text-slate-500 transition-colors hover:bg-slate-300/60 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100">
                <PlusIcon aria-hidden="true" className="size-4" />
              </button>}
            </div>
          </header>
          <div className="flex min-h-16 flex-col gap-2 px-2.5 pb-2.5">
            {items.map(ticket => <div className="relative" key={ticket.id}>
              {canDispatch && ticket.hasActions && <button type="button"
                className="absolute right-2 top-2 z-10 grid size-7 cursor-pointer place-items-center rounded-md bg-indigo-50 text-indigo-600 transition-colors duration-150 hover:bg-indigo-100 hover:text-indigo-700 aria-expanded:bg-indigo-100 aria-expanded:text-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70 active:bg-indigo-200 dark:bg-indigo-500/20 dark:text-indigo-300 dark:hover:bg-indigo-500/30 dark:aria-expanded:bg-indigo-500/30 dark:active:bg-indigo-500/40"
                aria-label={`Actions for ticket #${ticket.number}`} aria-haspopup="menu"
                aria-expanded={actionMenu?.number === ticket.number} title="Ticket actions" disabled={saving === ticket.id}
                onClick={e => {
                  const anchor = e.currentTarget;
                  setActionMenu(prev => prev?.number === ticket.number ? null : { number: ticket.number, anchor });
                }}><ZapIcon className="size-4" /></button>}
              <TicketCard ticket={ticket} type={types.data?.find(t => t.id === ticket.typeId)}
              fields={settings.data?.fields.filter(f => f.card && appliesTo(f, ticket)) ?? []}
              org={org} project={project} canWrite={canWrite} locked={ticket.lockedBy ?? null}
              activeRun={ticket.activeRun ?? null}
              saving={saving === ticket.id} dragged={dragged?.ticket.id === ticket.id}
              onDragStart={() => setDragged({ ticket, from: status.id })}
              onDragEnd={() => { setDragged(null); setOver(null); }} /></div>)}
            {list.data !== undefined && items.length === 0 &&
              <p className="px-2 py-4 text-center text-xs text-slate-400 dark:text-neutral-500">Nothing here.</p>}
          </div>
        </section>;
      })}
    </div>
    {subject && actionMenu && <TicketActions key={subject.id} ticket={subject} api={api} files={files}
      runPath={(pipeline, run) => paths.pipelineRun(org.slug, project.productSlug, project.slug, pipeline, run)}
      menu={{ anchor: actionMenu.anchor, onClose: () => setActionMenu(null) }} reload={list.reload} />}
    {creatingFor !== null && <TicketFormModal files={files} org={org} project={project} api={api} boardId={boardId} statuses={statuses.data ?? []} types={types.data ?? []}
      initialStatusId={creatingFor === "" ? undefined : creatingFor} initialGroup={createGroup}
      onClose={() => { setCreatingFor(null); setCreateGroup(""); }} onSaved={() => {
        setCreatingFor(null); setCreateGroup("");
        list.reload();
        window.dispatchEvent(new Event("flowistry:boards-changed"));
      }} />}
  </>;
}

function TicketCard({ ticket, type, org, project, fields, canWrite, locked, activeRun, saving, dragged, onDragStart, onDragEnd }: {
  fields: FieldDefinition[];
  ticket: Ticket; type: TicketType | undefined; org: Organization; project: Project; canWrite: boolean;
  locked: TicketLock | null; activeRun: TicketLock | null; saving: boolean; dragged: boolean; onDragStart: () => void; onDragEnd: () => void;
}) {
  const free = canWrite && locked === null;
  const pending = ticket.approvalSummary?.pending ?? 0;
  const awaitingRevision = (ticket.approvalSummary?.rejected ?? 0) > 0;
  const running = locked ?? activeRun;
  return <Link to={paths.ticket(org.slug, project.productSlug, project.slug, ticket.number)}
    draggable={free}
    onDragStart={e => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", `#${ticket.number}`);
      onDragStart();
    }}
    onDragEnd={onDragEnd}
    title={locked !== null ? `Locked by ${locked.pipelineName} Run #${locked.number}`
      : running !== null ? `Running ${running.pipelineName} Run #${running.number}`
      : free ? `Drag to another column, or open #${ticket.number}` : undefined}
    className={`block rounded-lg border bg-white p-3 shadow-sm transition-colors focus-visible:outline-indigo-500 dark:bg-neutral-900 ${
      pending > 0
        ? "border-orange-400 hover:border-orange-600 dark:border-orange-500/80 dark:hover:border-orange-400"
        : "border-slate-200 hover:border-indigo-400 dark:border-neutral-700 dark:hover:border-indigo-400/60"} ${
      free ? "cursor-grab active:cursor-grabbing" : ""} ${dragged ? "opacity-40" : saving ? "opacity-60" : ""}`}>
    <div className={`flex items-center gap-2 ${ticket.hasActions ? "pr-7" : ""}`}>
      <span className="font-mono text-xs text-slate-500 dark:text-neutral-400">#{ticket.number}</span>
      {typeChip(type)}
      {running !== null && <span className="ml-auto flex min-w-0 items-center gap-1 text-[10px] font-medium text-amber-600 dark:text-amber-400">
        <RunningIcon aria-hidden="true" className="size-3 shrink-0 animate-spin" />
        <span className="truncate">{running.pipelineName}</span>
      </span>}
    </div>
    <p className="mt-1.5 line-clamp-2 text-sm font-medium leading-snug text-slate-900 dark:text-neutral-100">{ticket.title}</p>
    {pending > 0 ? <div className="mt-2 flex w-fit items-center gap-1.5 rounded-md bg-orange-50 px-2 py-1 text-xs font-medium text-orange-800 dark:bg-orange-500/15 dark:text-orange-300">
      <ClipboardCheckIcon className="size-3.5 shrink-0" aria-hidden="true" />
      {pending} pending {pending === 1 ? "approval" : "approvals"}
    </div> : awaitingRevision && <p className="mt-2 text-xs text-slate-500 dark:text-neutral-400">Rejection pending</p>}
    {fields.map(f => ticket.fields?.[f.key] != null && <p key={f.key} className="mt-1 truncate text-xs text-slate-500 dark:text-neutral-400">
      {f.label}: <span className="text-slate-700 dark:text-neutral-200"><FieldValue field={f} value={ticket.fields[f.key]} compact /></span></p>)}
    {ticket.labels.length > 0 && <div className="mt-2 flex flex-wrap gap-1">
      {ticket.labels.map(label => <span key={label}
        className="rounded-full border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-500 dark:border-neutral-700 dark:text-neutral-400">{label}</span>)}
    </div>}
  </Link>;
}

type TicketEdits = Partial<Pick<Ticket, "title" | "description" | "typeId" | "statusId" | "labels">>;
const inlineField = "w-full min-h-9 rounded-md border border-transparent px-3 text-left text-sm text-slate-900 transition-colors enabled:cursor-pointer enabled:hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-neutral-100 dark:enabled:hover:bg-neutral-800 dark:focus-visible:bg-neutral-800";
const inlineFieldLabel = "block border-l border-transparent pl-3 text-xs font-medium text-slate-600 dark:text-neutral-400";

/** Mirror the text to grow with wrapped lines, including when the available width changes. */
function InlineTitle({ value, onChange, disabled }: {
  value: string; onChange: (text: string) => void; disabled: boolean;
}) {
  const style = "col-start-1 row-start-1 min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-md border border-transparent px-2 py-1";
  return <div className="grid min-w-0 flex-1 -mx-2 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl dark:text-neutral-50">
    <span aria-hidden="true" className={`${style} invisible`}>{value}{"\u200b"}</span>
    <textarea rows={1} aria-label="Ticket title" maxLength={200} disabled={disabled} placeholder="Ticket title"
      className={`${style} w-full resize-none overflow-hidden bg-transparent tracking-inherit outline-none transition-colors hover:border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 dark:hover:border-neutral-600 dark:focus:border-indigo-400`}
      value={value} onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }}
      onChange={e => onChange(e.target.value.replace(/[\r\n]+/g, " "))} />
  </div>;
}

function TicketDetail({ ctx, client, canDispatch, api, org, project, ticketNumber, canWrite, currentUserId, files }: {
  ctx: AuthContext; client: FlowistryClient; canDispatch: boolean; files: ProjectFiles;
  api: Api; org: Organization; project: Project; ticketNumber: number; canWrite: boolean; currentUserId: string;
}) {
  const ticket = useResource(() => api.get(ticketNumber), [api, ticketNumber]);
  const runs = useResource(() => api.runSummary(ticketNumber), [api, ticketNumber]);
  const summary = runs.data;
  const comments = useResource(() => api.comments(ticketNumber), [api, ticketNumber]);
  const settings = useResource(api.fieldSettings, [api, ticket.data?.fieldRevision]);
  const artifacts = useResource(() => api.artifacts(ticketNumber), [api, ticketNumber, runs.data]);
  const boardId = ticket.data?.boardId;
  const statuses = useResource(() => boardId === undefined ? Promise.resolve([]) : api.statuses(boardId), [api, boardId]);
  const types = useResource(() => boardId === undefined ? Promise.resolve([]) : api.types(boardId), [api, boardId]);
  const boardPath = boardId === undefined
    ? paths.boards(org.slug, project.productSlug, project.slug)
    : paths.board(org.slug, project.productSlug, project.slug, boardId);
  const [edits, setEdits] = useState<TicketEdits>({});
  const [editingDescription, setEditingDescription] = useState(false);
  const images = useDescriptionImages(files, org, project);
  const [labelDraft, setLabelDraft] = useState("");
  const [draft, setDraft] = useState<Draft>({});
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // The ticket's own lock also covers runs outside the recent history or hidden by permissions.
  const held = summary?.runs.find(ownsTicket) ?? ticket.data?.lockedBy ?? null;
  // Follow usage for unlocked runs too.
  const activeRun = held ?? summary?.runs.find(run => run.status === "running" || run.status === "queued");
  useEffect(() => {
    function refresh() { ticket.reload(); runs.reload(); comments.reload(); }
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [ticket.reload, runs.reload, comments.reload]);
  useEffect(() => {
    if (!activeRun) return;
    const timer = window.setTimeout(() => {
      if (document.hidden) return;
      runs.reload(); ticket.reload(); comments.reload();
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [activeRun, runs.reload, ticket.reload, comments.reload]);
  useEffect(() => {
    if (boardId === undefined) return;
    try { sessionStorage.setItem(`flowistry:board:${project.id}`, boardId); } catch { /* optional */ }
  }, [boardId, project.id]);

  function discard() {
    images.discard();
    setEditingDescription(false);
    setEdits({}); setDraft({}); setLabelDraft(""); setError("");
  }
  async function remove() {
    if (ticket.data === undefined) return;
    setBusy(true); setError("");
    try {
      await api.remove(ticket.data.number);
      window.dispatchEvent(new Event("flowistry:boards-changed"));
      navigate(boardPath);
    }
    catch (err) { setError(apiErrorMessage(err)); setBusy(false); ticket.reload(); }
  }

  if (ticket.error !== null)
    return <div className="space-y-3 p-6"><Link to={boardPath}>← Board</Link><Alert variant="error">{ticket.error}</Alert></div>;
  const t = ticket.data;
  if (t === undefined) return <Loading label="Opening ticket…" />;
  const current = { ...t, ...edits };
  const labels = withPendingLabel(current.labels, labelDraft);
  const patch: TicketEdits = {};
  for (const key of ["title", "description", "typeId", "statusId"] as const) {
    if (current[key] !== t[key]) patch[key] = current[key];
  }
  if (labels.length !== t.labels.length || labels.some((label, i) => label !== t.labels[i])) patch.labels = labels;
  const fields = settings.data?.fields.filter(f => appliesTo(f, current)) ?? [];
  const sidebar = fields.some(f => settings.data?.groups.some(g => g.sidebar && g.name === (f.group || "Custom fields")));
  const values = { ...t.fields };
  for (const f of fields) {
    if (!appliesTo(f, t) && values[f.key] == null && f.defaultValue != null) values[f.key] = f.defaultValue;
  }
  const changedFields = fields.filter(f => {
    const raw = draft[f.key];
    if (!f.human || raw === undefined) return false;
    if (f.type === "multi" || f.type === "artifacts") return raw !== JSON.stringify(values[f.key] ?? []);
    return raw !== displayValue(values[f.key], f.type === "json");
  });
  const standardChanged = Object.keys(patch).length > 0;
  const dirty = standardChanged || changedFields.length > 0;
  const editable = canWrite && held === null;
  const disabled = busy || !editable;
  const canSave = dirty && !disabled && !!current.title.trim() && current.description.length <= DESCRIPTION_LIMIT;
  const creator = t.createdByName?.trim() || (t.createdBy === currentUserId ? "You" : "Unknown user");
  const previousDescription = t.description;
  async function save() {
    if (!canSave) return;
    setBusy(true); setError("");
    try {
      const custom = parseDraft(changedFields, draft);
      const imageKeys = changedFields.filter(f => f.type === "image" && typeof custom[f.key] === "string").map(f => f.key);
      const bodies: string[] = [];
      let descriptionIndex = -1;
      if (standardChanged && patch.description !== undefined) {
        descriptionIndex = bodies.length;
        bodies.push(patch.description);
      }
      const imageIndexes = new Map<string, number>();
      for (const key of imageKeys) {
        imageIndexes.set(key, bodies.length);
        bodies.push(custom[key] as string);
      }
      const uploaded = bodies.length > 0 ? await images.uploadMany(bodies) : [];
      if (descriptionIndex >= 0) patch.description = uploaded[descriptionIndex]!;
      for (const [key, index] of imageIndexes) custom[key] = uploaded[index]!;
      const previousFieldImages = projectImageUrls(JSON.stringify(current.fields ?? {}));
      if (standardChanged) {
        const saved = await api.update(ticketNumber, {
          ...patch, ...(changedFields.length || patch.typeId ? { fields: custom, expectedRevision: current.fieldRevision } : {}),
        });
        ticket.setData(saved);
        await cleanupRemovedProjectImages(files,
          [previousDescription, ...previousFieldImages],
          [saved.description, ...projectImageUrls(JSON.stringify(saved.fields ?? {}))]);
      } else {
        const saved = await api.setFields(ticketNumber, { values: custom, expectedRevision: current.fieldRevision });
        ticket.setData({ ...current, ...saved });
        ticket.reload();
        await cleanupRemovedProjectImages(files,
          previousFieldImages,
          projectImageUrls(JSON.stringify(saved.fields ?? {})));
      }
      images.clear();
      discard(); runs.reload();
    } catch (err) { setError(apiErrorMessage(err)); ticket.reload(); }
    finally { setBusy(false); }
  }
  const artifactBase = `/api/orgs/${encodeURIComponent(org.slug)}/projects/${project.id}/tickets/${ticketNumber}/artifacts`;
  const editBlockedReason = !canWrite
    ? "You don't have permission to edit tickets in this project."
    : held !== null
      ? `Locked by ${held.pipelineName} Run #${held.number}. Ticket edits unlock when the run finishes.`
      : undefined;
  const handoff = { api, ticket: { ...current, fields: values }, settings: settings.data, artifacts: artifacts.data ?? [],
    canWrite: editable, draft, images, onChange: (key: string, value: string) => setDraft(prev => ({ ...prev, [key]: value })),
    reload: () => { ticket.reload(); runs.reload(); },
    runPath: (id: string, run: string) => paths.pipelineRun(org.slug, project.productSlug, project.slug, id, run) };
  return <>
    <PageHeader icon={BoardsIcon}
      crumbs={[{ label: org.name, to: paths.org(org.slug) }, { label: "Products", to: paths.org(org.slug, "projects") }, { label: project.productName, to: paths.product(org.slug, project.productSlug) },
    { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) },
        { label: "Board", to: boardPath }, { label: `#${t.number}` }]}
      title={current.title || `Ticket #${t.number}`}
      titleControl={editable && <InlineTitle disabled={busy} value={current.title} onChange={title => setEdits(prev => ({ ...prev, title }))} />}
      subtitle={<span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span>Ticket #{t.number}</span>
        <span>Created by</span>
        <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-slate-700 dark:text-neutral-200">
          <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-indigo-100 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200">{creator[0]?.toUpperCase()}</span>
          <span className="break-words">{creator}</span>
        </span>
        <time dateTime={t.createdAt} title={new Date(t.createdAt).toLocaleString()}>
          {new Date(t.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</time>
      </span>}
      actions={canWrite && <div className="flex flex-wrap gap-2">
        <button className={btnPrimary} disabled={!canSave} onClick={save}>
          <SaveIcon aria-hidden="true" className="size-4" />{busy && !removing ? "Saving…" : "Save"}</button>
        {dirty && <button className={btnSecondary} disabled={busy} onClick={discard}>Discard</button>}
        <button className={btnDanger} disabled={disabled} onClick={() => setRemoving(true)}>
          <TrashIcon aria-hidden="true" className="size-4" />Delete</button>
      </div>}>
      <div className="@container mt-5">
        <div className="grid grid-cols-2 items-start gap-3 @2xl:grid-cols-[minmax(0,12rem)_minmax(0,12rem)_minmax(14rem,1fr)]">
          {(["statusId", "typeId"] as const).map(key => {
            const label = key === "statusId" ? "Status" : "Type";
            const list = key === "statusId" ? statuses : types;
            return <div key={key} className="min-w-0 space-y-1.5">
              <div className={inlineFieldLabel}>{label}</div>
              <IconSelect idleClassName={inlineField} label={`Ticket ${label.toLowerCase()}`} disabled={disabled || !list.data?.length} value={current[key]}
                options={(list.data ?? []).map(s => ({ value: s.id, label: s.name, icon: s.icon, color: s.color }))}
                onChange={id => setEdits(prev => ({ ...prev, [key]: id }))} />
            </div>;
          })}
          <div className="col-span-2 min-w-0 space-y-1.5 @2xl:col-span-1">
            <label htmlFor="ticket-labels" className={inlineFieldLabel}>Labels</label>
            <TicketLabels inline labels={current.labels} pending={labelDraft} setPending={setLabelDraft} disabled={disabled}
              onChange={labels => setEdits(prev => ({ ...prev, labels }))} />
          </div>
        </div>
      </div>
      {(!current.title.trim() || error || statuses.error || types.error) && <div className="mt-3">
        <Alert variant="error">{!current.title.trim() ? "A title is required." : error || statuses.error || types.error}</Alert>
      </div>}
    </PageHeader>
    {held !== null && <div className="px-4 sm:px-8">
      <p role="status" className="flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
        <RunningIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 animate-spin" />
        <span>{held.pipelineName} Run #{held.number} {held.status === "queued" ? "is queued" : "is running"}.
          Ticket edits and approval decisions are locked until it finishes.</span>
      </p>
    </div>}
    <div className={`grid grid-cols-1 items-start gap-4 px-4 py-6 sm:px-8 ${sidebar ? "lg:grid-cols-[minmax(0,1fr)_18rem]" : ""}`}>
      <div className="min-w-0 space-y-4">
        {canDispatch && <TicketActions api={api} ticket={t} files={files} reload={handoff.reload} runPath={handoff.runPath}
          blocked={dirty ? "Save or discard changes before running an action." : busy || held ? "Ticket is busy." : ""} />}
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">Description</h2>
            {editable && <button type="button" disabled={busy} className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-indigo-600 hover:underline disabled:opacity-50 dark:text-indigo-300"
              onClick={() => setEditingDescription(value => !value)}>
              {!editingDescription && <RenameIcon aria-hidden="true" className="size-3.5" />}
              {editingDescription ? "Preview" : "Edit description"}
            </button>}
          </div>
          {editable && editingDescription
            ? <Suspense fallback={<Loading label="Loading editor…" />}>
                <MarkdownEditor key={t.description} label="Description" body={current.description} limit={DESCRIPTION_LIMIT} busy={busy}
                  addImage={images.stage} resolve={images.resolve} autoFocus onSubmit={save} hint="save"
                  onChange={description => setEdits(prev => ({ ...prev, description }))} />
              </Suspense>
            : current.description.trim() !== ""
              ? <CommentBody text={current.description} resolve={images.resolve} />
              : editable
                ? <button type="button" className="w-full cursor-pointer py-1 text-left text-sm text-slate-500 hover:text-indigo-600 dark:text-neutral-400"
                    disabled={busy} onClick={() => setEditingDescription(true)}>Add a description…</button>
                : <p className="text-sm text-slate-400 dark:text-neutral-500">No description yet.</p>}
          {images.progress && <p role="status" className="mt-2 text-xs">{images.progress}</p>}
          {current.description.length > DESCRIPTION_LIMIT && <Alert variant="error">Description exceeds 20,000 characters.</Alert>}
        </article>
        {settings.error && <Alert variant="error">{settings.error}</Alert>}
        <fieldset disabled={busy} className="min-w-0 space-y-4 empty:hidden">
          <TicketFields {...handoff} editBlockedReason={editBlockedReason} />
        </fieldset>
        {grants(ctx.permissions, "repo:read") && <TicketCode client={client} ctx={ctx} org={org} project={project} ticket={t} />}
        <Artifacts {...handoff} canWrite={canWrite} reload={artifacts.reload} error={artifacts.error} base={artifactBase} />
        <TicketApprovals api={api} ticketNumber={ticketNumber} canWrite={editable && !busy && !dirty}
          runState={activeRun ? "running" : summary?.runs[0]?.id}
          reload={handoff.reload} runPath={handoff.runPath} artifacts={handoff.artifacts} artifactBase={artifactBase} />
        <Suspense fallback={<Loading label="Loading comments…" />}>
          <TicketComments api={api} files={files} org={org} project={project} ticketNumber={ticketNumber} canWrite={canWrite} currentUserId={currentUserId}
            comments={comments.data} error={comments.error} reload={comments.reload}
            runPath={(id, run) => paths.pipelineRun(org.slug, project.productSlug, project.slug, id, run)} />
        </Suspense>
        {runs.error !== null && <Alert variant="error">{runs.error}</Alert>}
        {summary === undefined && runs.error === null && <Loading label="Loading runs…" />}
        {summary && <div className="@container">
          <div className="grid items-start gap-4 @2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">
                  <PipelineIcon aria-hidden="true" className="size-4 text-indigo-600 dark:text-indigo-400" />
                  Pipeline runs
                </h2>
                {summary.runCount > summary.runs.length && <span className="text-xs text-slate-500 dark:text-neutral-400">
                  Latest {summary.runs.length} of {summary.runCount.toLocaleString()}
                </span>}
              </div>
              {summary.runs.length === 0
                ? <p className="mt-2 text-sm text-slate-500 dark:text-neutral-400">No pipeline runs yet.</p>
                : <ul className="mt-1 divide-y divide-slate-100 dark:divide-neutral-800">
                  {summary.runs.map(run => <TicketRunRow key={run.id} run={run} org={org} project={project} />)}
                </ul>}
            </section>
            <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
              <TicketTokenUsage summary={summary} />
            </section>
          </div>
        </div>}
      </div>
      {sidebar && <aside className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <TicketFields {...handoff} sidebar editBlockedReason={editBlockedReason} />
        </fieldset>
      </aside>}
    </div>
    {removing && <Modal title={`Delete ticket #${t.number}?`} onClose={() => { if (!busy) setRemoving(false); }}
      footer={<><button className={btnSecondary} disabled={busy} onClick={() => setRemoving(false)}>Cancel</button>
        <button className={btnDangerSolid} disabled={disabled} onClick={() => void remove()}>Delete ticket</button></>}>
      <p>This removes the ticket from the board. This cannot be undone.</p>
      {error !== "" && <Alert variant="error">{error}</Alert>}
    </Modal>}
  </>;
}

/** One row of a ticket's run history: its pipeline, its state, and a link to the review page. */
function TicketRunRow({ run, org, project }: { run: TicketRun; org: Organization; project: Project }) {
  const status = RUN_STATUS[run.status];
  const Icon = status.icon;
  const took = runDuration(run);
  return <li>
    <Link to={paths.pipelineRun(org.slug, project.productSlug, project.slug, run.pipelineId, run.id)}
      className="flex items-center gap-3 py-2 transition-colors hover:bg-slate-50 dark:hover:bg-neutral-800/60">
      <Icon aria-hidden="true" className={`size-4 shrink-0 ${runStatusIconCls(status)}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{run.pipelineName} Run #{run.number}</span>
        <span className="block truncate text-xs text-slate-500 dark:text-neutral-400">
          {status.label} — {run.actionLabel ?? (run.sourceEvent === null ? "Manual" : TICKET_EVENT_LABELS[run.sourceEvent])}
          {took !== undefined && `, ${took}`}{run.error !== null && `, ${run.error}`}</span>
      </span>
      <time dateTime={run.createdAt} className="hidden shrink-0 text-xs text-slate-500 sm:block dark:text-neutral-400">
        {formatRelative(run.createdAt)}
      </time>
      <ChevronRightIcon aria-hidden="true" className="size-4 shrink-0 text-slate-400 dark:text-neutral-500" />
    </Link>
  </li>;
}

const labelLimit = 10;
function withPendingLabel(labels: string[], raw: string) {
  const value = raw.trim();
  return !value || labels.includes(value) || labels.length >= labelLimit ? labels : [...labels, value];
}

function TicketLabels({ labels, pending, setPending, onChange, disabled, inline = false }: {
  labels: string[]; pending: string; setPending: (value: string) => void;
  onChange: (labels: string[]) => void; disabled: boolean; inline?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  function commit() {
    const next = withPendingLabel(labels, pending);
    if (next !== labels) onChange(next);
    setPending("");
  }
  const full = labels.length >= labelLimit;
  const badge = "inline-flex max-w-full items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 py-0.5 text-xs font-medium text-indigo-700 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200";
  if (inline && (!editing || disabled)) return <button ref={trigger} type="button" id="ticket-labels" disabled={disabled}
    className={`${inlineField} group flex flex-wrap items-center gap-1.5 py-1`} onClick={() => setEditing(true)}>
    {labels.length ? labels.map(label => <span key={label} className={`${badge} px-2`}>
      <span className="min-w-0 truncate" title={label}>{label}</span>
    </span>) : <span className="text-slate-500 dark:text-neutral-400">No labels</span>}
    {!disabled && <RenameIcon aria-hidden="true" className="ml-auto size-3.5 shrink-0 text-slate-500 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 dark:text-neutral-400" />}
  </button>;
  return <div className={`flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-slate-300 bg-white ${inline ? "px-3" : "px-2"} py-1 text-sm focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/15 dark:border-neutral-600 dark:bg-neutral-900`}
    onBlur={e => {
      if (e.currentTarget.contains(e.relatedTarget)) return;
      commit();
      if (inline) setEditing(false);
    }}
    onKeyDown={e => {
      if (inline && e.key === "Escape") {
        setPending("");
        setEditing(false);
        requestAnimationFrame(() => trigger.current?.focus());
      }
    }}>
    {labels.map(label => <span key={label} className={`${badge} pl-2 pr-1`}>
      <span className="min-w-0 truncate" title={label}>{label}</span>
      {!disabled && <button type="button" aria-label={`Remove label ${label}`} onMouseDown={e => e.preventDefault()}
        onClick={() => { input.current?.focus(); onChange(labels.filter(item => item !== label)); }}
        className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full text-indigo-500 hover:bg-indigo-200/70 hover:text-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-500/30 dark:hover:text-indigo-100">
        <XIcon aria-hidden="true" className="size-3.5" /></button>}
    </span>)}
    <input id="ticket-labels" ref={input} autoFocus={inline} className="min-w-20 flex-1 border-0 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-slate-400 dark:placeholder:text-neutral-500"
      disabled={disabled} readOnly={full} maxLength={40} placeholder={full ? "10 labels" : "Add label…"}
      value={pending} onChange={e => {
        const parts = e.target.value.split(",");
        const tail = parts.pop() ?? "";
        const next = parts.reduce(withPendingLabel, labels);
        if (next !== labels) onChange(next);
        setPending(next.length >= labelLimit ? "" : tail);
      }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === " " || e.key === "," || e.key === "Enter") { e.preventDefault(); commit(); }
        else if (e.key === "Backspace" && !pending && labels.length) onChange(labels.slice(0, -1));
      }} />
  </div>;
}

function TicketFormModal({ api, boardId, statuses, types, initialStatusId, initialGroup, onClose, onSaved, files, org, project }: {
  files: ProjectFiles; org: Organization; project: Project;
  api: Api; boardId: string; statuses: TicketStatus[]; types: TicketType[];
  initialStatusId?: string | undefined; initialGroup?: string | undefined; onClose: () => void; onSaved: () => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const images = useDescriptionImages(files, org, project);
  const [typeId, setTypeId] = useState(types[0]?.id ?? "");
  const settings = useResource(api.fieldSettings, [api]);
  const [draft, setDraft] = useState<Draft>({});
  const [groupFilter, setGroupFilter] = useState(initialGroup ?? "");
  const fields = settings.data?.fields.filter(f => f.human && appliesTo(f, { boardId, typeId })
    && !["artifact", "artifacts"].includes(f.type)) ?? [];
  const fieldGroups = settings.data?.groups ?? [];
  const groupOf = (field: FieldDefinition) => field.group.trim() || DEFAULT_FIELD_GROUP;
  const selectedGroupMeta = fieldGroups.find(group => group.name === groupFilter);
  const selectedGroupName = selectedGroupMeta?.name ?? "";
  const tabGroups = fieldGroups.filter(group =>
    fields.some(field => groupOf(field) === group.name) || group.name === selectedGroupName);
  const shownFields = selectedGroupName === "" ? fields : fields.filter(field => groupOf(field) === selectedGroupName);
  const [labels, setLabels] = useState<string[]>([]);
  const [labelDraft, setLabelDraft] = useState("");
  const [statusId, setStatusId] = useState(initialStatusId ?? statuses[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const canSave = !busy && !!title.trim() && description.length <= DESCRIPTION_LIMIT;
  async function save() {
    if (!canSave) return;
    const missing = fields.find(field => {
      if (!field.required) return false;
      const raw = Object.hasOwn(draft, field.key)
        ? draft[field.key]!
        : field.defaultValue != null ? displayValue(field.defaultValue, field.type === "json") : "";
      try { return !validFieldValue(field, parseFieldDraftRaw(field, raw)); }
      catch { return true; }
    });
    if (missing) {
      const missingGroup = groupOf(missing);
      const hidden = selectedGroupName !== "" && missingGroup !== selectedGroupName;
      if (hidden) setGroupFilter("");
      setError(`${missing.label} is required${hidden ? ` (in ${missingGroup})` : ""}.`);
      return;
    }
    setBusy(true); setError("");
    const payload = {
      title, statusId,
      ...(typeId !== "" && { typeId }),
      labels: withPendingLabel(labels, labelDraft),
    };
    try {
      const custom = parseDraft(fields, draft);
      const imageKeys = fields.filter(f => f.type === "image" && typeof custom[f.key] === "string").map(f => f.key);
      const uploaded = await images.uploadMany([description, ...imageKeys.map(key => custom[key] as string)]);
      imageKeys.forEach((key, index) => { custom[key] = uploaded[index + 1]!; });
      await api.create({ ...payload, boardId, fields: custom, description: uploaded[0]! });
      images.clear();
      onSaved();
    } catch (err) { setError(apiErrorMessage(err)); setBusy(false); }
  }
  return <Modal title="New ticket" width="max-w-2xl" stickyFooter
    onClose={() => { if (!busy) onClose(); }}
    footer={<><button className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={!canSave} onClick={() => void save()}>
        {busy ? "Saving…" : "Create ticket"}</button></>}>
    <div className="space-y-3">
      <label className="block text-sm">Title
        <input className={`${inputCls} mt-1`} autoFocus maxLength={200} disabled={busy} value={title} onChange={e => setTitle(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") void save(); }} /></label>
      <div className="grid grid-cols-2 gap-3">
        <span className="block text-sm">Type
          <span className="mt-1 block"><IconSelect label="Ticket type" disabled={busy} value={typeId}
            options={types.map(t => ({ value: t.id, label: t.name, icon: t.icon, color: t.color }))}
            onChange={setTypeId} /></span></span>
        <span className="block text-sm">Status
          <span className="mt-1 block"><IconSelect label="Ticket status" disabled={busy} value={statusId}
            options={statuses.map(s => ({ value: s.id, label: s.name, icon: s.icon, color: s.color }))}
            onChange={setStatusId} /></span></span>
      </div>
      <div className="block text-sm">
        <label htmlFor="ticket-labels">Labels <span className="text-slate-400 dark:text-neutral-500">(press Space or comma to add)</span></label>
        <div className="mt-1"><TicketLabels labels={labels} pending={labelDraft} setPending={setLabelDraft} disabled={busy} onChange={setLabels} /></div>
      </div>
      <div className="space-y-1 text-sm">
        <div>Description</div>
        <Suspense fallback={<Loading label="Loading editor…" />}>
          <MarkdownEditor label="Description" body={description} limit={DESCRIPTION_LIMIT} busy={busy}
            addImage={images.stage} resolve={images.resolve} onSubmit={save} hint="create" onChange={setDescription} />
        </Suspense>
        {images.progress && <p role="status" className="text-xs">{images.progress}</p>}
      </div>
      {settings.error && <Alert variant="error">{settings.error}</Alert>}
      {fields.length > 0 && (tabGroups.length > 1 || selectedGroupName !== "") && <div role="tablist" aria-label="Field groups"
        className="flex flex-wrap items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-neutral-700 dark:bg-neutral-800/60">
        <button type="button" role="tab" aria-selected={selectedGroupName === ""} onClick={() => setGroupFilter("")}
          className={`cursor-pointer rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            selectedGroupName === "" ? "bg-white text-slate-900 shadow-sm dark:bg-neutral-900 dark:text-neutral-100"
              : "text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-200"}`}>
          All fields
        </button>
        {tabGroups.map(group => <button key={group.id ?? group.name} type="button" role="tab" aria-selected={selectedGroupName === group.name}
          onClick={() => setGroupFilter(group.name)}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            selectedGroupName === group.name ? "bg-white text-slate-900 shadow-sm dark:bg-neutral-900 dark:text-neutral-100"
              : "text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-200"}`}>
          <StatusIcon name={group.icon} color={group.color} className="size-3.5 shrink-0" />{group.name}
        </button>)}
      </div>}
      {fields.length > 0 && shownFields.length === 0 && selectedGroupName !== "" &&
        <p className="text-sm text-slate-500 dark:text-neutral-400">
          No fields in {selectedGroupName} yet{selectedGroupMeta?.description.trim() ? ` — ${selectedGroupMeta.description}` : "."}
        </p>}
      <FieldInputs fields={shownFields} draft={draft} change={setDraft} groups={fieldGroups} images={images} />
      {error !== "" && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}
