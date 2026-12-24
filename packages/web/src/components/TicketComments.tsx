import { useState } from "react";
import type { FlowistryClient, Organization, Project, TicketComment } from "@flowistry/core";
import type { ProjectFiles } from "../projectImage.js";
import Alert from "./Alert.js";
import Link from "./Link.js";
import Modal from "./Modal.js";
import RowActions from "./RowActions.js";
import CommentEditor from "./CommentEditor.js";
import CommentBody from "./CommentBody.js";
import { CommentIcon, PipelineIcon, RenameIcon, TrashIcon } from "./icons.js";
import { apiErrorMessage, btnDangerSolid, btnSecondary, formatRelative } from "./ui.js";

interface Props {
  api: ReturnType<FlowistryClient["tickets"]>;
  files: ProjectFiles;
  org: Organization;
  project: Project;
  ticketNumber: number;
  canWrite: boolean;
  currentUserId: string;
  comments: TicketComment[] | undefined;
  error: string | null;
  reload: () => void;
  runPath: (pipeline: string, run: string) => string;
}

export default function TicketComments({ api, files, org, project, ticketNumber, canWrite, currentUserId, comments, error, reload, runPath }: Props) {
  const [action, setAction] = useState<{ id: string; type: "edit" | "delete" } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  async function remove(id: string) {
    setDeleting(true);
    setDeleteError("");
    try {
      await api.removeComment(ticketNumber, id);
      setAction(null);
      reload();
    } catch (err) { setDeleteError(apiErrorMessage(err)); }
    finally { setDeleting(false); }
  }

  return <section aria-label="Comments" className="space-y-3">
    <div className="flex items-center gap-2 px-1 pt-1">
      <CommentIcon aria-hidden="true" className="size-4 text-slate-500 dark:text-neutral-400" />
      <h2 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Comments</h2>
      {comments && <span className="rounded-full bg-slate-100 px-2 text-xs font-medium leading-5 tabular-nums text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">{comments.length}</span>}
    </div>
    {error && <div className="mt-3"><Alert variant="error">{error}</Alert></div>}
    {!comments && !error && <p className="mt-3 text-sm text-slate-500 dark:text-neutral-400">Loading comments…</p>}
    {comments && comments.length > 0 && <ul className="space-y-3">
      {comments.map(comment => {
        const own = canWrite && comment.authorType === "user" && comment.authorId === currentUserId;
        const pipeline = comment.authorType === "pipeline";
        const editing = action?.id === comment.id && action.type === "edit";
        const confirming = action?.id === comment.id && action.type === "delete";
        return <li key={comment.id} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:px-5 sm:py-4 dark:border-neutral-800 dark:bg-neutral-900">
          <span aria-hidden="true" className={`grid size-8 place-items-center text-sm font-semibold ${pipeline
            ? "rounded-lg bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"
            : "rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200"}`}>
            {pipeline ? <PipelineIcon className="size-4" /> : comment.authorName.trim().charAt(0).toUpperCase() || "?"}
          </span>
          <div className="flex min-w-0 items-center gap-1">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-neutral-400">
              <span className="truncate text-sm font-semibold text-slate-900 dark:text-neutral-100" title={comment.authorName}>{comment.authorName}</span>
              {pipeline && <span className="rounded bg-violet-100 px-1.5 py-0.5 font-medium text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">Pipeline</span>}
              <time dateTime={comment.createdAt} title={new Date(comment.createdAt).toLocaleString()}>{formatRelative(comment.createdAt)}</time>
              {comment.updatedAt !== comment.createdAt && <span title={new Date(comment.updatedAt).toLocaleString()}>(edited)</span>}
              {pipeline && comment.pipelineId && comment.runId && <Link to={runPath(comment.pipelineId, comment.runId)}
                className="font-medium text-indigo-600 hover:underline dark:text-indigo-300">View run</Link>}
            </div>
            {own && !action && <RowActions label="Comment actions" actions={[
              { label: "Edit comment", icon: RenameIcon, run: () => setAction({ id: comment.id, type: "edit" }) },
              { label: "Delete comment", icon: TrashIcon, danger: true, run: () => { setDeleteError(""); setAction({ id: comment.id, type: "delete" }); } },
            ]} />}
          </div>
          <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-2">
            {editing
              ? <CommentEditor files={files} org={org} project={project} initial={comment.body} onCancel={() => setAction(null)} onSave={async body => {
                  await api.updateComment(ticketNumber, comment.id, body);
                  setAction(null);
                  reload();
                }} />
              : <CommentBody text={comment.body} />}
            {confirming && <Modal title="Delete comment?" description="This will permanently delete your comment."
              onClose={() => { if (!deleting) setAction(null); }}
              footer={<>
                <button type="button" autoFocus className={btnSecondary} disabled={deleting} onClick={() => setAction(null)}>Cancel</button>
                <button type="button" className={btnDangerSolid} disabled={deleting} onClick={() => void remove(comment.id)}>
                  <TrashIcon aria-hidden="true" className="size-4" />{deleting ? "Deleting…" : "Delete comment"}
                </button>
              </>}>
              <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-neutral-800 dark:bg-neutral-950/60">
                <CommentBody text={comment.body} />
              </div>
              {deleteError && <div className="mt-3"><Alert variant="error">{deleteError}</Alert></div>}
            </Modal>}
          </div>
        </li>;
      })}
    </ul>}
    {canWrite
      ? <CommentEditor files={files} org={org} project={project} onSave={async body => { await api.addComment(ticketNumber, body); reload(); }} />
      : <p className="mt-3 text-xs text-slate-500 dark:text-neutral-400">You need project write permission to add a comment.</p>}
  </section>;
}
