import MarkdownEditor from "../components/MarkdownEditor.js";
import { useMemo, useState } from "react";
import { grants, type AuthContext, type Board, type FlowistryClient, type Organization, type Project,
  type TicketStatusColor, type TicketStatusIcon } from "@flowistry/core";
import { navigate, paths } from "../router.js";
import { useResource } from "../useResource.js";
import Link from "../components/Link.js";
import Alert from "../components/Alert.js";
import Modal from "../components/Modal.js";
import PageHeader from "../components/PageHeader.js";
import { StatusStylePicker } from "../components/StatusIcon.js";
import { ArrowLeftIcon, BoardsIcon, TrashIcon } from "../components/icons.js";
import { apiErrorMessage, btnDanger, btnDangerSolid, btnPrimary, btnSecondary, inputCls, Loading } from "../components/ui.js";
import BoardActions from "../components/BoardActions.js";
import { BoardVocabularyEditor } from "./ProjectSettingsPage.js";

interface Props {
  client: FlowistryClient; ctx: AuthContext; org: Organization; project: Project; boardId: string;
}

const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900";

/** Per-board settings page: rename/delete a board and edit its columns and ticket types. */
export default function BoardSettingsPage({ client, ctx, org, project, boardId }: Props) {
  const canWrite = grants(ctx.permissions, "project:write");
  const boardsApi = useMemo(() => client.boards(org.slug, project.id), [client, org.slug, project.slug]);
  const boards = useResource(boardsApi.list, [boardsApi]);
  if (boards.error !== null) return <div className="p-6"><Alert variant="error">{boards.error}</Alert></div>;
  if (boards.data === undefined) return <Loading label="Loading board settings…" />;
  const board = boards.data.find(entry => entry.id === boardId);
  if (board === undefined) {
    const first = boards.data[0];
    return <div className="space-y-3 p-6">
      <Alert variant="error">Board not found. It may have been deleted.</Alert>
      <Link to={first === undefined
        ? paths.project(org.slug, project.productSlug, project.slug)
        : paths.board(org.slug, project.productSlug, project.slug, first.id)} className={btnSecondary}>
        {first === undefined ? "Back to project" : "Open board"}
      </Link>
    </div>;
  }
  return <BoardSettingsInner key={board.id} client={client} org={org} project={project} board={board}
    canWrite={canWrite} refreshBoards={boards.reload} />;
}

function BoardSettingsInner({ client, org, project, board, canWrite, refreshBoards }: {
  client: FlowistryClient; org: Organization; project: Project; board: Board; canWrite: boolean; refreshBoards: () => void;
}) {
  const boardsApi = useMemo(() => client.boards(org.slug, project.id), [client, org.slug, project.slug]);
  const api = useMemo(() => client.tickets(org.slug, project.id), [client, org.slug, project.slug]);
  const [name, setName] = useState(board.name);
  const [description, setDescription] = useState(board.description);
  const [icon, setIcon] = useState<TicketStatusIcon>(board.icon);
  const [color, setColor] = useState<TicketStatusColor>(board.color);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const dirty = name.trim() !== "" &&
    (name.trim() !== board.name || description.trim() !== board.description ||
      icon !== board.icon || color !== board.color);

  async function saveBoard() {
    if (!dirty) return;
    setBusy(true); setError("");
    try {
      await boardsApi.update(board.id, {
        name: name.trim(), description: description.trim(), icon, color,
      });
      window.dispatchEvent(new Event("flowistry:boards-changed"));
      refreshBoards();
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  async function removeBoard() {
    setBusy(true); setError("");
    try {
      await boardsApi.remove(board.id);
      window.dispatchEvent(new Event("flowistry:boards-changed"));
      refreshBoards();
      navigate(paths.boards(org.slug, project.productSlug, project.slug));
    } catch (err) { setError(apiErrorMessage(err)); setBusy(false); }
  }

  return <>
    <PageHeader icon={BoardsIcon}
      crumbs={[
        { label: org.name, to: paths.org(org.slug) },
        { label: "Products", to: paths.org(org.slug, "projects") },
        { label: project.productName, to: paths.product(org.slug, project.productSlug) },
        { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) },
        { label: board.name, to: paths.board(org.slug, project.productSlug, project.slug, board.id) },
        { label: "Settings" },
      ]}
      title={`${board.name} settings`}
      subtitle={`${project.name} · columns and ticket types for this board`}
      actions={<Link to={paths.board(org.slug, project.productSlug, project.slug, board.id)} className={btnSecondary}>
        <ArrowLeftIcon aria-hidden="true" className="size-4" />Board
      </Link>} />
    <div className="space-y-4 px-4 py-6 sm:px-8">
      <section className={card}>
        <h2 className="text-lg font-semibold">Board</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">
          Rename this board, update its description or style, or remove it. Columns and ticket types below are scoped
          to this board only.
        </p>
        <div className="mt-4 max-w-md space-y-3">
          <label className="block text-sm">Board name
            <input className={`${inputCls} mt-1`} maxLength={60} disabled={!canWrite || busy} value={name}
              onChange={e => setName(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter" && dirty && !busy) void saveBoard(); }} /></label>
          <div className="text-sm">Description
            <div className="mt-1"><MarkdownEditor label="Description" limit={2000} busy={!canWrite || busy}
              placeholder="What work belongs on this board?" body={description} onChange={setDescription} /></div>
          </div>
          <div className="flex items-end gap-3">
            <span className="text-sm">Icon & color
              <span className="mt-1 block"><StatusStylePicker name={icon} color={color} disabled={!canWrite || busy}
                label="Choose board icon and color"
                onChange={({ icon: nextIcon, color: nextColor }) => {
                  if (nextIcon !== undefined) setIcon(nextIcon);
                  if (nextColor !== undefined) setColor(nextColor);
                }} /></span></span>
          </div>
          {error !== "" && <Alert variant="error">{error}</Alert>}
          {canWrite && <div className="flex flex-wrap items-center gap-2">
            <button className={btnPrimary} disabled={!dirty || busy} onClick={() => void saveBoard()}>
              {busy ? "Saving…" : "Save changes"}
            </button>
            <span className="flex-1" />
            <button className={btnDanger} disabled={busy} onClick={() => { setError(""); setRemoving(true); }}>
              <TrashIcon aria-hidden="true" className="size-4" />Delete board
            </button>
          </div>}
        </div>
      </section>
      <BoardActions client={client} org={org.slug} project={project.id} boardId={board.id} canWrite={canWrite} />
      <BoardVocabularyEditor key={board.id} api={api} board={board} canWrite={canWrite} />
    </div>
    {removing && <Modal title={`Delete “${board.name}”?`} onClose={() => { if (!busy) setRemoving(false); }}
      footer={<><button className={btnSecondary} disabled={busy} onClick={() => setRemoving(false)}>Cancel</button>
        <button className={btnDangerSolid} disabled={busy} onClick={() => void removeBoard()}>
          {busy ? "Deleting…" : "Delete board"}</button></>}>
      <p>This removes the board with its columns and ticket types. A board that still has tickets, or the project's last
        board, cannot be deleted. This cannot be undone.</p>
      {error !== "" && <div className="mt-3"><Alert variant="error">{error}</Alert></div>}
    </Modal>}
  </>;
}
