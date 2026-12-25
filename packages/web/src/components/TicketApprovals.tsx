import MarkdownEditor from "./MarkdownEditor.js";
import { useState } from "react";
import {
  latestReview, type ApprovalDecision, type ApprovalSource, type ApprovalVersion,
  type FlowistryClient, type ReviewItem, type TicketApproval, type TicketArtifact,
} from "@flowistry/core";
import { isProjectImage } from "../projectImage.js";
import { useResource } from "../useResource.js";
import Alert from "./Alert.js";
import CommentBody from "./CommentBody.js";
import { ZoomableImage } from "./ImageLightbox.js";
import JsonTree from "./JsonTree.js";
import Link from "./Link.js";
import Modal from "./Modal.js";
import { Select } from "./Select.js";
import { ArtifactContent } from "./TicketHandoff.js";
import {
  CheckIcon, ChevronRightIcon, CircleDashedIcon, CircleXIcon, ClipboardCheckIcon, ClockIcon, ErrorIcon,
  HistoryIcon, PipelineIcon, SuccessIcon, UndoIcon,
} from "./icons.js";
import { apiErrorMessage, btnDangerSolid, btnPrimary, btnSecondary } from "./ui.js";

type RunPath = (pipeline: string, run: string) => string;
type AnswerSelection = { kind: "preset"; value: string } | { kind: "custom" };
interface Props {
  api: ReturnType<FlowistryClient["tickets"]>; ticketNumber: number; canWrite: boolean;
  runPath: RunPath; reload: () => void; runState: string | undefined; artifacts: TicketArtifact[]; artifactBase: string;
}
const muted = "text-xs text-slate-500 dark:text-neutral-400";
const link = "font-medium text-indigo-700 hover:underline dark:text-indigo-300";
const states = {
  approve: { label: "Approved", icon: CheckIcon, color: "text-emerald-700 dark:text-emerald-400" },
  reject: { label: "Rejected", icon: CircleXIcon, color: "text-rose-700 dark:text-rose-400" },
  pending: { label: "Pending", icon: CircleDashedIcon, color: "text-amber-700 dark:text-amber-400" },
  closed: { label: "Not reviewed", icon: CircleDashedIcon, color: "text-slate-500 dark:text-neutral-400" },
};
const setStates = {
  completed: { label: "Approved", icon: SuccessIcon, color: "text-emerald-600 dark:text-emerald-400" },
  pending: { label: "Pending", icon: ClockIcon, color: "text-orange-600 dark:text-orange-400" },
  pendingRejected: { label: "Rejection pending", icon: ErrorIcon, color: "text-rose-600 dark:text-rose-400" },
  rejected: { label: "Rejected", icon: ErrorIcon, color: "text-rose-600 dark:text-rose-400" },
  cancelled: { label: "Cancelled", icon: CircleXIcon, color: "text-rose-600 dark:text-rose-400" },
};
const formats = {
  markdown: "Markdown", text: "Plain text", choice: "Choice", json: "JSON", image: "Image", artifact: "Artifact",
};

function Source({ source, runPath }: { source: ApprovalSource; runPath: RunPath }) {
  return <Link className={link} to={runPath(source.pipelineId, source.runId)}>
    {source.pipelineName} Run #{source.runNumber}
  </Link>;
}

function ReviewRow({ item, isPending, onOpen }: {
  item: ReviewItem; isPending: boolean; onOpen: (version: ApprovalVersion) => void;
}) {
  const version = latestReview(item);
  const answer = version.decision?.answer;
  const state = states[version.decision?.action ?? (isPending ? "pending" : "closed")];
  return <button type="button" onClick={() => onOpen(version)}
    className="flex min-h-10 w-full cursor-pointer items-start gap-2 rounded-lg bg-slate-50 px-2 py-2.5 text-left transition-colors
      hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-500 active:bg-indigo-100 pointer-coarse:min-h-11
      dark:bg-white/5 dark:hover:bg-white/10 dark:active:bg-white/15">
    <span title={state.label} className={`mt-0.5 shrink-0 ${state.color}`}>
      <state.icon className="size-4" aria-hidden="true" />
    </span>
    <span className="min-w-0 flex-1 leading-5">
      <span className="font-medium">{item.name}</span>
      {answer !== undefined ? <span className={`text-slate-600 dark:text-neutral-300${version.decision?.customAnswer ? " line-clamp-2" : ""}`}>
        <span aria-hidden="true" className="mx-2 text-slate-400 dark:text-neutral-600">—</span>
        <span className="sr-only">Answer: </span>{answer}
      </span> : <span className={`ml-2 ${muted}`}>{formats[item.format]}</span>}
      {version.version > 1 && <span className={`ml-2 ${muted}`}>v{version.version}</span>}
      {!item.required && <span className={`ml-2 ${muted}`}>Optional</span>}
    </span>
    <span className={version.decision?.action === "approve" ? "sr-only" : `text-xs font-medium leading-5 ${state.color}`}>
      {state.label}
    </span>
  </button>;
}

function ReviewContent({ item, version, artifacts, artifactBase }: Pick<Props, "artifacts" | "artifactBase"> & {
  item: ReviewItem; version: ApprovalVersion;
}) {
  const value = version.value;
  if (item.format === "json") return <JsonTree value={value} />;
  const text = String(value);
  if (item.format === "markdown" || item.format === "choice") return <CommentBody text={text} />;
  if (item.format === "image" && isProjectImage(text)) return <div className="flex justify-center">
    <ZoomableImage src={text} alt={item.name} imgClassName="max-h-[55dvh] max-w-full object-contain" />
  </div>;
  if (item.format === "artifact") {
    const artifact = artifacts.find(a => a.id === text.toLowerCase());
    const url = `${artifactBase}/${encodeURIComponent(text)}`;
    return <div className="space-y-3">
      <a href={url} className={link} download={artifact?.name ?? true}>Download {artifact ? `${artifact.name} (v${artifact.version})` : "artifact"}</a>
      {artifact && <ArtifactContent item={artifact} url={url} />}
    </div>;
  }
  return <pre className="whitespace-pre-wrap font-sans">{text}</pre>;
}

export default function TicketApprovals({ api, ticketNumber, canWrite, reload, runState, runPath, artifacts, artifactBase }: Props) {
  const approvals = useResource(() => api.approvals(ticketNumber), [api, ticketNumber, runState]);
  // Keep the exact reviewed snapshot open during refreshes. Never submit feedback against replacement content.
  const [review, setReview] = useState<{ set: TicketApproval; item: ReviewItem; version: ApprovalVersion }>();
  const [cancel, setCancel] = useState<TicketApproval>();
  const [comment, setComment] = useState("");
  const [answer, setAnswer] = useState<AnswerSelection>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function close() {
    setReview(undefined); setCancel(undefined); setComment(""); setAnswer(undefined); setError("");
  }
  function openReview(set: TicketApproval, item: ReviewItem, version: ApprovalVersion) {
    setAnswer(undefined);
    setComment("");
    setError("");
    setReview({ set, item, version });
  }
  async function decide(set: TicketApproval, action: ApprovalDecision["action"], item?: ReviewItem) {
    setBusy(true); setError("");
    try {
      const updated = await api.decideApproval(ticketNumber, set.id, {
        revision: set.revision, action, itemId: item?.id,
        ...(action === "approve" || action === "reject" ? { comment } : {}),
        ...(action === "approve" && item?.format === "choice" && answer
          ? answer.kind === "custom" ? { customAnswer: true } : { answer: answer.value }
          : {}),
      });
      approvals.setData(approvals.data?.map(a => a.id === set.id ? updated : a) ?? []);
      close();
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); approvals.reload(); reload(); }
  }
  if (!approvals.data?.length) return approvals.error ? <Alert variant="error">{approvals.error}</Alert> : null;
  const stale = review && approvals.data.find(a => a.id === review.set.id)?.revision !== review.set.revision;
  const latest = review && review.version.version === latestReview(review.item).version;
  const actionable = review && canWrite && latest && !stale && review.set.status === "pending";
  const pending = actionable && !review.version.decision;
  const reopen = actionable && !!review.version.decision;
  const savedDecision = review?.version.decision;
  const presetAnswer = pending ? (answer?.kind === "preset" ? answer.value : undefined)
    : savedDecision?.customAnswer ? undefined : savedDecision?.answer;
  const customSelected = pending ? answer?.kind === "custom" : savedDecision?.customAnswer === true;
  const needsAnswer = review?.item.format === "choice" && (!answer || (customSelected && !comment.trim()));
  return <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 text-sm shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
    <h2 className={`flex items-center gap-2 font-semibold uppercase tracking-wide ${muted}`}>
      <ClipboardCheckIcon aria-hidden="true" className="size-4 text-indigo-600 dark:text-indigo-400" />Approvals
    </h2>
    {approvals.error && <Alert variant="error">{approvals.error}</Alert>}
    {error !== "" && review === undefined && cancel === undefined && <div className="mt-2"><Alert variant="error">{error}</Alert></div>}
    <div className="-mx-2 -mb-2 mt-2 divide-y divide-slate-100 dark:divide-neutral-800">
      {approvals.data.map(set => {
        const required = set.items.filter(i => i.required);
        const approved = required.filter(i => latestReview(i).decision?.action === "approve").length;
        const rejectedCount = set.items.filter(i => latestReview(i).decision?.action === "reject").length;
        const hasRejected = rejectedCount > 0;
        const allRequiredApproved = required.every(i => latestReview(i).decision?.action === "approve");
        const canSubmitApprovals = allRequiredApproved && !hasRejected;
        const isPending = set.status === "pending";
        const status = isPending && hasRejected ? setStates.pendingRejected : setStates[set.status];
        const createdAt = new Date(set.createdAt);
        return <details key={set.id} open={isPending} className="group [overflow-wrap:anywhere]">
          <summary className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 py-2 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-white/5 [&::-webkit-details-marker]:hidden">
            <ChevronRightIcon aria-hidden="true" className={`size-4 shrink-0 group-open:rotate-90 motion-safe:transition-transform ${muted}`} />
            <span title={status.label} className="shrink-0">
              <status.icon aria-hidden="true" className={`size-[18px] fill-current/10 ${status.color}`} />
              <span className="sr-only">{status.label}</span>
            </span>
            <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 px-1 text-xs font-semibold tabular-nums text-slate-600 dark:bg-neutral-700 dark:text-neutral-200">
              {set.items.length}<span className="sr-only"> {set.items.length === 1 ? "item" : "items"}</span>
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
              <span className="min-w-0 font-semibold">{set.title}</span>
              <time className={`tabular-nums ${muted}`} dateTime={set.createdAt} title={createdAt.toLocaleString()}>
                {createdAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
              </time>
            </span>
          </summary>
          <div className="mb-4 border-slate-200 sm:ml-10 sm:border-l sm:pl-3 dark:border-neutral-700">
            {set.description && <p className="mb-2.5 whitespace-pre-wrap pt-2 text-left text-sm leading-5 text-slate-600 dark:text-neutral-400">{set.description}</p>}
            <div className="space-y-1.5 pointer-coarse:space-y-2">
              {set.items.map(item => <ReviewRow key={item.id} item={item} isPending={isPending}
                onOpen={version => openReview(set, item, version)} />)}
            </div>
            <footer className={`mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-200 px-2 pt-2 dark:border-neutral-700/70 ${muted}`}>
              <span className="flex min-w-0 items-center gap-2">
                <PipelineIcon aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0 leading-6">Requested by <Source source={set.source} runPath={runPath} /></span>
              </span>
              {isPending && <span className={canSubmitApprovals ? "font-medium text-emerald-700 dark:text-emerald-400" : undefined}>
                {approved}/{required.length} required items approved</span>}
              {isPending && hasRejected && <span className="font-medium text-rose-700 dark:text-rose-400">
                {rejectedCount} {rejectedCount === 1 ? "item" : "items"} rejected</span>}
              {set.cancelledBy && <span>Cancelled by {set.cancelledBy.name} on {new Date(set.cancelledBy.at).toLocaleString()}</span>}
              {canWrite && isPending && <div className="ml-auto flex flex-wrap items-center gap-2">
                <button type="button" disabled={busy || !canSubmitApprovals}
                  title={hasRejected ? "This set has a rejected item. Submit reject instead."
                    : allRequiredApproved ? "Submit this approval set and start downstream pipelines"
                      : "Approve all required items before submitting"}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-indigo-600 px-3 text-xs font-medium text-white shadow-sm transition-colors hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-40"
                  onClick={() => void decide(set, "submit")}>
                  <CheckIcon aria-hidden="true" className="size-3.5" />Submit approvals
                </button>
                <button type="button" disabled={busy || !hasRejected}
                  title={hasRejected ? "Reject this approval set and start rejection pipelines"
                    : "Reject at least one item before submitting the rejection"}
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-rose-600 px-3 text-xs font-medium text-white shadow-sm transition-colors hover:bg-rose-500 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-rose-500 disabled:cursor-default disabled:opacity-40"
                  onClick={() => void decide(set, "submitReject")}>
                  <CircleXIcon aria-hidden="true" className="size-3.5" />Submit reject
                </button>
                <button type="button" disabled={busy} title="Cancel this approval set without starting pipelines"
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-600 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-indigo-500 disabled:cursor-default disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-red-500/40 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                  onClick={() => { setError(""); setCancel(set); }}>
                  <CircleXIcon aria-hidden="true" className="size-3.5" />Cancel approvals
                </button>
              </div>}
            </footer>
          </div>
        </details>;
      })}
    </div>
    {cancel && <Modal title="Cancel approvals?" description={`Close “${cancel.title}” without starting any further pipelines. Review history will be kept.`}
      onClose={() => { if (!busy) close(); }} footer={<>
        <button className={btnSecondary} disabled={busy} onClick={close}>Keep open</button>
        <button className={btnDangerSolid} disabled={busy || !canWrite} onClick={() => void decide(cancel, "cancel")}>Cancel approvals</button>
      </>}>{error && <Alert variant="error">{error}</Alert>}</Modal>}
    {review && <Modal width={review.item.format === "choice" ? "max-w-2xl" : "max-w-4xl"} stickyFooter
      title={review.item.name} onClose={() => { if (!busy) close(); }}
      description={<div className={`flex flex-wrap items-center gap-x-3 gap-y-1 [overflow-wrap:anywhere] ${muted}`}>
        <span>{review.set.title}</span>
        <span className="rounded-full border border-slate-200 px-2 py-0.5 text-[11px] font-medium dark:border-neutral-700">
          {review.item.required ? "Required" : "Optional"}
        </span>
        {review.item.versions.length === 1 ? <span>Version {review.version.version}</span> : (
          <label className="inline-flex items-center gap-1 rounded-md hover:text-indigo-600 focus-within:ring-2 focus-within:ring-indigo-500 dark:hover:text-indigo-300">
            <HistoryIcon className="size-3.5" aria-hidden="true" />
            <Select label="Review version" title="Review version" value={String(review.version.version)} disabled={busy}
              buttonClassName="h-7 min-w-0 cursor-pointer rounded-md border border-transparent bg-transparent px-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:cursor-default dark:text-neutral-300 dark:hover:bg-neutral-800"
              onChange={value => {
                const version = review.item.versions.find(v => v.version === Number(value));
                if (!version) return;
                setAnswer(undefined);
                setComment("");
                setReview({ ...review, version });
              }}
              options={[...review.item.versions].reverse().map(v => ({
                value: String(v.version),
                label: `Version ${v.version} (${v.decision ? states[v.decision.action].label : "Unreviewed"})`,
              }))} />
          </label>
        )}
      </div>}
      footer={<div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2">
        <div className={`min-w-0 flex-auto [overflow-wrap:anywhere] ${muted}`}>
          <span className="inline-flex flex-wrap items-center gap-x-2">
            <Source source={review.version.source} runPath={runPath} />
            <time dateTime={review.version.createdAt} title={new Date(review.version.createdAt).toLocaleString()}>
              {new Date(review.version.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
            </time>
          </span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {pending ? <>
            <button className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm font-medium text-rose-700 transition-colors enabled:hover:bg-rose-50 disabled:cursor-default disabled:opacity-50 dark:text-rose-400 dark:enabled:hover:bg-rose-500/10"
              disabled={busy || !comment.trim()} onClick={() => void decide(review.set, "reject", review.item)}>
              <CircleXIcon className="size-4" aria-hidden="true" />Reject
            </button>
            <button className={btnPrimary} disabled={busy || needsAnswer}
              onClick={() => void decide(review.set, "approve", review.item)}>
              <CheckIcon className="size-4" aria-hidden="true" />Approve
            </button>
          </> : <>
            <button className={btnSecondary} disabled={busy} onClick={close}>Close</button>
            {reopen && <button className={btnPrimary} disabled={busy} onClick={() => void decide(review.set, "reopen", review.item)}>
              <UndoIcon className="size-4" aria-hidden="true" />Reopen
            </button>}
          </>}
        </div>
      </div>}>
      <div className="space-y-4 text-sm [overflow-wrap:anywhere]">
        {review.version.reopenedBy && <p className={muted}>Reopened by {review.version.reopenedBy.name}</p>}
        <div key={review.version.version} className="min-w-0 [&_.markdown-code]:border-0">
          <ReviewContent item={review.item} version={review.version} artifacts={artifacts} artifactBase={artifactBase} />
        </div>
        {review.item.format === "choice" && <fieldset className="min-w-0">
          <legend className="mb-1 font-medium">
            {pending ? "Choose an answer" : "Answer options"}
          </legend>
          <div className="-mx-2">
            {[...(review.item.options ?? []), ...(review.item.allowCustomAnswer ? [null] : [])].map(option => <label
              key={option === null ? "custom" : `preset:${option}`}
              className={`flex min-h-9 items-start gap-2.5 rounded-lg px-2 py-2 leading-5 transition-colors pointer-coarse:min-h-11 pointer-coarse:py-3
                has-checked:bg-indigo-50 has-checked:text-indigo-800 dark:has-checked:bg-indigo-500/15 dark:has-checked:text-indigo-200
                has-focus-visible:ring-2 has-focus-visible:ring-indigo-500 ${
                  pending && !busy ? "cursor-pointer hover:bg-slate-50 dark:hover:bg-neutral-800" : ""
                }`}>
              <input type="radio" className="mt-0.5 size-4 shrink-0 cursor-inherit accent-indigo-600 dark:accent-indigo-400"
                name={`approval-answer-${review.item.id}-${review.version.version}`} value={option ?? ""}
                checked={option === null ? customSelected : presetAnswer === option}
                disabled={!pending || busy} onChange={() => {
                  if (option === null) setAnswer({ kind: "custom" });
                  else setAnswer({ kind: "preset", value: option });
                }} />
              <span className="min-w-0 whitespace-pre-wrap">{option ?? "Custom answer"}</span>
            </label>)}
            {(review.item.options ?? []).length === 0 && <p className={muted}>No answer options were configured for this item.</p>}
          </div>
        </fieldset>}
        {review.version.suggestion && <p className="whitespace-pre-wrap rounded-lg bg-indigo-50 p-3 dark:bg-indigo-500/10">
          <strong>Suggested related changes: </strong>{review.version.suggestion}
        </p>}
        {review.version.decision && <div className="space-y-1">
          <p className={muted}>{states[review.version.decision.action].label} by {review.version.decision.name} on {new Date(review.version.decision.at).toLocaleString()}</p>
          {review.version.decision.customAnswer && <div><strong>Answer</strong><CommentBody text={review.version.decision.answer ?? ""} /></div>}
          {review.version.decision.feedback && <div><strong>Comment</strong><CommentBody text={review.version.decision.feedback} /></div>}
        </div>}
        {pending && <div>
          <span className="flex flex-wrap items-baseline gap-x-2 font-medium">
            {customSelected ? "Your answer" : "Comment"}
            <span className={`font-normal ${muted}`}>{customSelected ? "Required" : "Required for rejection"}</span>
          </span>
          <div className="mt-1.5">
            <MarkdownEditor key={customSelected ? "custom" : "comment"} autoFocus={customSelected && pending}
              label={customSelected ? "Your answer" : "Comment"} limit={16000} busy={busy} body={comment}
              placeholder={customSelected ? "Write your answer." : "Add a note or explain what needs to change."}
              onChange={setComment} />
          </div>
        </div>}
        {stale && <p role="status" className={muted}>This review changed. Close and reopen it to see the latest version.</p>}
        {error && <Alert variant="error">{error}</Alert>}
      </div>
    </Modal>}
  </section>;
}
