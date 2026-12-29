import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Circle, CircleX, GitBranch, GitMerge, GitPullRequest, LoaderCircle, RotateCw, Search } from "lucide-react";
import { grants, reviewReady, type AuthContext, type CodeReview, type FlowistryClient, type Organization,
  type Project, type ReviewDecision, type ReviewRevision, type Ticket, type TicketBranch } from "@flowistry/core";
import Alert from "../components/Alert.js";
import Link from "../components/Link.js";
import Modal from "../components/Modal.js";
import PageHeader from "../components/PageHeader.js";
import ReviewPatch, { type Anchor } from "../components/ReviewPatch.js";
import { apiErrorMessage, btnDanger, btnPrimary, btnSecondary, formatDuration, formatRelative, inputCls, Loading, textareaCls } from "../components/ui.js";
import { navigate, paths } from "../router.js";
import { useResource } from "../useResource.js";

interface Props { client: FlowistryClient; ctx: AuthContext; org: Organization; project: Project }
const card = "min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900";
const muted = "text-xs text-slate-500 dark:text-neutral-400";
const link = "font-medium text-indigo-600 hover:underline dark:text-indigo-400";
const divider = "divide-y divide-slate-100 dark:divide-neutral-800";
const short = (sha: string) => sha.slice(0, 8);
const closed = (r: CodeReview) => ["merged", "closed"].includes(r.status);
function useReviews({ client, org, project, ctx }: Props) {
  const api = useMemo(() => client.reviews(org.slug, project.id), [client, org.slug, project.id]);
  const base = paths.project(org.slug, project.productSlug, project.slug, "reviews");
  return { api, base, write: grants(ctx.permissions, "repo:write") };
}
function usePoll(reload: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => { if (!document.hidden) reload(); }, 6000);
    return () => clearInterval(id);
  }, [reload, enabled]);
}
function status(r: CodeReview) {
  if (r.status !== "open") return { changes_requested: "Changes requested", approved: "Approved", closed: "Closed", merged: "Merged" }[r.status];
  if (reviewReady(r.revision.checks)) return "Ready for review";
  return r.revision.checks.some(c => (c.status === "failed" || c.status === "error") && c.required) ? "Checks failed" : "Checking";
}
function Badge({ review }: { review: CodeReview }) {
  const label = status(review);
  const color = closed(review) ? "bg-slate-100 text-slate-600 dark:bg-neutral-800 dark:text-neutral-300"
    : ["Ready for review", "Approved"].includes(label) ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
    : label === "Checking" ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300"
    : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300";
  return <span className={"rounded-full px-2.5 py-1 text-xs font-medium " + color}>{label}</span>;
}
function Rows({ rows, base }: { rows: CodeReview[]; base: string }) {
  return <div className={divider}>{rows.map(r => {
    const checks = r.revision.checks;
    return <Link to={base + "/" + r.id} key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-4 hover:bg-slate-50 dark:hover:bg-white/5">
      {r.status === "merged" ? <GitMerge className="size-5 text-violet-500" /> : <GitPullRequest className="size-5 text-indigo-500" />}
      <div className="min-w-[12rem] flex-1">
        <div className="break-words text-sm font-semibold"><span className={muted}>CR-{r.number} · </span>{r.title}</div>
        <div className={"mt-1 break-words " + muted}>#{r.branch.ticketNumber} · {r.branch.repository} → {r.branch.target} · Revision {r.revision.number} · {formatRelative(r.updatedAt)}</div>
      </div>
      <span className={muted}>{checks.filter(c => c.status === "passed").length}/{checks.length} passed</span><Badge review={r} />
    </Link>;
  })}</div>;
}

export default function ReviewsPage(props: Props & { reviewId: string | undefined }) {
  const { org, project, reviewId } = props;
  const { api, base } = useReviews(props);
  const inbox = useResource(() => reviewId ? Promise.resolve([]) : api.list(), [api, reviewId]);
  usePoll(inbox.reload, !reviewId);
  const [tab, setTab] = useState("Open");
  const [query, setQuery] = useState("");
  const [setup, showSetup] = useState(false);
  const canInstall = (["repo:write", "project:write", "task:dispatch"] as const).every(p => grants(props.ctx.permissions, p));
  if (!grants(props.ctx.permissions, "repo:read")) return <div className="p-6">Repository access is required.</div>;
  if (reviewId) return <ReviewPage key={reviewId} {...props} id={reviewId} />;
  const groups = ["Open", "Ready for review", "In progress", "Closed"];
  const matches = (r: CodeReview, key: string) => key === "Closed" ? closed(r) : !closed(r)
    && (key === "Open" || (key === "Ready for review") === (status(r) === "Ready for review"));
  const rows = inbox.data?.filter(r => matches(r, tab)
    && (r.title + " CR-" + r.number + " #" + r.branch.ticketNumber + " " + r.branch.repository).toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <PageHeader title="Code reviews" icon={GitPullRequest} crumbs={[{ label: org.name, to: paths.org(org.slug) },
      { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) }, { label: "Code reviews" }]}
      actions={<>{canInstall && <button className={btnPrimary} onClick={() => showSetup(true)}>Set up development</button>}
        <button className={btnSecondary} onClick={inbox.reload}><RotateCw className="size-4" />Refresh</button></>} />
    {setup && <DevelopmentSetup {...props} close={() => showSetup(false)} />}
    <div className="space-y-5 p-4 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1">{groups.map(key => <button key={key} onClick={() => setTab(key)}
          className={"cursor-pointer rounded-lg px-3 py-2 text-sm font-medium " + (tab === key ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300" : "text-slate-500 hover:bg-slate-200 dark:text-neutral-400 dark:hover:bg-neutral-800")}>
          {key} <span className="ml-1 text-xs">{inbox.data?.filter(r => matches(r, key)).length}</span></button>)}</div>
        <label className="relative"><Search className="absolute left-3 top-2.5 size-4 text-slate-400" />
          <input className={inputCls + " pl-9!"} placeholder="Search reviews or tickets" value={query} onChange={e => setQuery(e.target.value)} /></label>
      </div>
      {inbox.error && <Alert variant="error">{inbox.error}</Alert>}
      <div className={card}>{rows?.length ? <Rows rows={rows} base={base} /> : rows ? <div className="p-12 text-center">
        <GitPullRequest className="mx-auto mb-3 size-7 text-indigo-500" />
        <h2 className="font-semibold">{inbox.data?.length ? "No matching reviews" : "No reviews yet"}</h2>
        <p className={"mt-2 " + muted}>{inbox.data?.length ? "Try another filter." : "Push a commit to a ticket branch, then create a review on the ticket or in a pipeline."}</p>
      </div> : !inbox.error && <Loading />}</div>
    </div>
  </>;
}

function Checks({ v, org, project, review }: Props & { v: ReviewRevision; review: CodeReview }) {
  return <section className={card + " " + divider}>
    <h2 className="flex justify-between px-5 py-4 text-sm font-semibold">Checks
      <span className={muted}>{v.checks.filter(c => c.status === "passed").length} of {v.checks.length} passed</span></h2>
    {v.checks.map(c => <div key={c.name} className="p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {c.status === "passed" ? <CheckCircle2 className="size-4 text-emerald-500" /> : c.status === "failed" || c.status === "error" ? <CircleX className="size-4 text-rose-500" />
          : c.status === "running" ? <LoaderCircle className="size-4 animate-spin text-indigo-500" /> : <Circle className="size-4 text-slate-400" />}
        <span className="font-medium">{c.name}</span>{!c.required && <span className={muted}>Optional</span>}
        <span className={"ml-auto capitalize " + muted}>{c.status}</span>
        {c.startedAt && c.finishedAt && <span className={muted}>{formatDuration(Date.parse(c.finishedAt) - Date.parse(c.startedAt))}</span>}
        {c.runId && c.pipelineId && <Link className={link} to={paths.pipelineRun(org.slug, project.productSlug, project.slug, c.pipelineId, c.runId)}>Run</Link>}
      </div>
      {c.summary && <p className="mt-2 whitespace-pre-wrap break-words pl-6">{c.summary}</p>}
      {c.details && <details className="mt-2 pl-6"><summary className={"cursor-pointer " + muted}>Details</summary>
        <pre className="max-h-80 overflow-auto py-2 text-xs">{c.details}</pre></details>}
      {c.artifacts?.map((aid, i) => <a key={aid} className={link + " ml-6"} download href={"/api/orgs/" + encodeURIComponent(org.slug) + "/projects/" + project.id + "/tickets/" + review.branch.ticketNumber + "/artifacts/" + aid}>Report {i + 1}</a>)}
    </div>)}
  </section>;
}

function ReviewPage(props: Props & { id: string }) {
  const { id, project, org, client } = props;
  const { api, base, write } = useReviews(props);
  const result = useResource(() => api.get(id), [api, id]);
  const r = result.data;
  const [selected, select] = useState<number>();
  const [previous, setPrevious] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("Overview");
  const v = r?.revisions.find(v => v.number === selected) ?? r?.revision;
  const patch = useResource(() => v ? api.diff(id, v.number, previous).then(value => ({ value, number: v.number, previous })) : Promise.resolve(null),
    [id, v?.number, previous, api]);
  // Never silently move an open decision form to a newer revision.
  useEffect(() => { if (r && selected === undefined) select(r.revision.number); }, [r, selected]);
  usePoll(result.reload, !busy && !!r && !closed(r));
  if (!r || !v) return result.error ? <Alert variant="error">{result.error}</Alert> : <Loading />;
  const current = v.number === r.revision.number;
  const canAct = write && current && !closed(r);
  const visible = patch.data?.number === v.number && patch.data.previous === previous && !patch.error;
  const act = async (action: ReviewDecision["action"], message = text, anchor?: Anchor) => {
    if (busy) return false;
    setBusy(true); setError("");
    try {
      if (action === "refresh") {
        const sync = await client.repositories(org.slug, project.id).sync(r.branch.repositoryId);
        if (sync.error) throw new Error(sync.error);
      }
      const next = await api.decide(id, { action, text: message, revision: v.number, head: v.head, ...anchor });
      if (next.revision.number !== v.number) { select(next.revision.number); setPrevious(false); }
      if (!anchor) setText("");
      return true;
    } catch (e) { setError(apiErrorMessage(e)); return false; }
    finally { setBusy(false); result.reload(); }
  };
  const ticket = paths.ticket(org.slug, project.productSlug, project.slug, r.branch.ticketNumber);
  return <>
    <PageHeader title={r.title} icon={GitPullRequest} badge={"CR-" + r.number} crumbs={[
      { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) }, { label: "Code reviews", to: base }, { label: "CR-" + r.number }]}
      subtitle={<><Link className={link} to={ticket}>Ticket #{r.branch.ticketNumber}</Link> · {r.branch.repository} · ticket/{r.branch.ticketNumber} → {r.branch.target}</>}
      actions={<Badge review={r} />} />
    <div className="mx-auto max-w-[96rem] space-y-5 p-4 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-4">{["Overview", "Changes", "Checks", "Discussion"].map(key =>
          <button key={key} onClick={() => setTab(key)} className={"cursor-pointer border-b-2 py-2 text-sm font-medium " +
            (tab === key ? "border-indigo-500 text-indigo-600 dark:text-indigo-400" : "border-transparent text-slate-500 dark:text-neutral-400")}>{key}</button>)}</div>
        <div className="flex flex-wrap items-center gap-3"><code className={muted}>{short(v.base)} → {short(v.head)}</code>
          <select aria-label="Review revision" className={inputCls + " w-auto!"} value={v.number} onChange={e => { select(Number(e.target.value)); setPrevious(false); setText(""); }}>
            {r.revisions.map(item => <option key={item.number} value={item.number}>Revision {item.number}{item.number === r.revision.number ? " · Latest" : ""}</option>)}
          </select></div>
      </div>
      {!current && <button className={btnSecondary} onClick={() => { select(r.revision.number); setPrevious(false); setText(""); }}>Viewing history · Open latest revision</button>}
      {(error || result.error) && <Alert variant="error">{error || result.error}</Alert>}
      {tab === "Overview" && <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className={card + " p-5 text-sm"}><h2 className="mb-3 font-semibold">Summary</h2>
          <p className="whitespace-pre-wrap break-words">{v.summary || r.title}</p>
          <p className={muted + " mt-5"}>Submitted by {v.entries[0]?.author} · {formatRelative(v.createdAt)}</p>
        </section><Checks {...props} review={r} v={v} />
      </div>}
      {tab === "Checks" && <Checks {...props} review={r} v={v} />}
      {(tab === "Overview" || tab === "Changes") && <>
        {v.number > 1 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={previous} onChange={e => setPrevious(e.target.checked)} />Compare with revision {v.number - 1}</label>}
        {patch.error ? <Alert variant="error">{patch.error}</Alert> : visible && patch.data ? <ReviewPatch key={v.number + String(previous)}
          patch={patch.data.value} entries={previous ? [] : v.entries}
          onComment={canAct && !previous ? (anchor, note) => act("comment", note, anchor) : undefined} /> : <Loading />}
      </>}
      {(tab === "Discussion" || tab === "Overview") && <section className={card + " " + divider}>
        <h2 className="px-5 py-4 text-sm font-semibold">Discussion & activity</h2>
        {v.entries.map((e, i) => <div className="px-5 py-3 text-sm" key={i}><b>{e.author}</b>
          <span className={"ml-2 " + muted}>{e.action.replaceAll("_", " ")} · {formatRelative(e.at)}</span>
          {e.path && <p className="mt-1 break-all font-mono text-xs text-indigo-500">{e.path} · {e.side} line {e.line}</p>}
          {e.text && <p className="mt-1 whitespace-pre-wrap break-words">{e.text}</p>}</div>)}
      </section>}
      {canAct && <section className={card + " space-y-3 p-4"}>
        <textarea className={textareaCls} maxLength={16000} placeholder="Write feedback for this revision…" value={text} onChange={e => setText(e.target.value)} />
        <div className="flex flex-wrap items-center gap-2">
          <button className={btnSecondary} disabled={busy || !text.trim()} onClick={() => void act("comment")}>Comment</button>
          {r.status !== "changes_requested" && <button className={btnSecondary} disabled={busy || !text.trim()} onClick={() => void act("request_changes")}>Request changes</button>}
          <button className={btnDanger} disabled={busy} onClick={() => { if (confirm("Close this review without merging?")) void act("close"); }}>Close</button>
          <span className="flex-1" />
          {r.status === "open" && <button className={btnSecondary} disabled={busy} onClick={() => { if (confirm("Start a new revision and run all checks again?")) void act("retry", ""); }}>Retry checks</button>}
          <button className={btnSecondary} disabled={busy} onClick={() => void act("refresh", "")}>Update from {r.branch.target}</button>
          {r.status === "open" && <button className={btnSecondary} disabled={busy || !visible || !reviewReady(v.checks)} onClick={() => void act("approve")}>Approve</button>}
          {r.status !== "changes_requested" && <button className={btnPrimary} disabled={busy || !visible || !reviewReady(v.checks)}
            onClick={() => void act(r.status === "approved" ? "merge" : "approve_merge")}><GitMerge className="size-4" />
            {r.status === "approved" ? "Merge" : "Approve & merge"}</button>}
        </div>
        <p className={muted}>Merge publishes {short(v.head)} to {r.branch.repository} / {r.branch.target}. New commits require fresh checks and approval.</p>
      </section>}
    </div>
  </>;
}

export function TicketCode(props: Props & { ticket: Ticket }) {
  const { ticket, client, org, project } = props;
  const { api, base, write } = useReviews(props);
  const resource = useResource(async () => Promise.all([api.branches(ticket.id), api.list(ticket.id)]), [api, ticket.id]);
  const [branches, reviews] = resource.data ?? [[], []];
  const [mode, setMode] = useState<"branches" | "reviews">("branches");
  const [create, setCreate] = useState(false);
  const [branch, setBranch] = useState<TicketBranch>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [repoId, choose] = useState("");
  const [target, setTarget] = useState("");
  const [checks, setChecks] = useState("Typecheck, Build, Tests, AI review");
  const repos = useResource(async () => create ? client.repositories(org.slug, project.id).list() : [], [create, project.id]);
  const repo = repos.data?.find(r => r.id === repoId) ?? repos.data?.[0];
  const patch = useResource(() => branch ? api.branchDiff(branch) : Promise.resolve(null), [api, branch]);
  usePoll(resource.reload, !create && !branch);
  function close() { setBranch(undefined); setCreate(false); setError(""); }
  const submit = async () => {
    setBusy(true); setError("");
    try {
      if (branch) {
        const list = checks.split(",").map(name => name.trim()).filter(Boolean);
        const review = await api.create({ branchId: branch.id, head: branch.head, title: ticket.title, checks: list.map(name => ({ name })) });
        navigate(base + "/" + review.id);
      } else if (repo) {
        await api.checkout(ticket.id, repo.id, target || repo.defaultBranch);
        close(); resource.reload();
      }
    } catch (e) { setError(apiErrorMessage(e)); }
    finally { setBusy(false); }
  };
  return <section className={card + " " + divider}>
    <div className="flex flex-wrap items-center gap-4 px-5 py-3 text-sm font-medium">
      {(["branches", "reviews"] as const).map(key => <button key={key} className={"cursor-pointer capitalize " + (mode === key ? link : muted)}
        onClick={() => setMode(key)}>{key} ({key === "branches" ? branches.length : reviews.length})</button>)}
      {write && mode === "branches" && <button className={"ml-auto cursor-pointer " + link} onClick={() => setCreate(true)}>New branch</button>}
    </div>
    {resource.error && <Alert variant="error">{resource.error}</Alert>}
    {mode === "reviews" ? reviews.length ? <Rows rows={reviews} base={base} /> : <p className={muted + " p-5"}>No reviews on this ticket.</p>
      : branches.length ? branches.map(b => {
        const open = reviews.find(r => !closed(r) && r.branch.id === b.id);
        return <div key={b.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
          <GitBranch className="size-4 text-indigo-500" />
          <div className="min-w-0 flex-1 break-all">{b.repository} · ticket/{ticket.number} → {b.target}
            <p className={muted + " font-mono"}>{short(b.base)} → {short(b.head)} {b.merged ? "· Merged" : ""}</p></div>
          <button className={btnSecondary} onClick={() => setBranch(b)}>View changes</button>
          {open && <Link to={base + "/" + open.id} className={link}>CR-{open.number}</Link>}
        </div>;
      }) : <p className={muted + " px-5 py-3"}>No ticket branches yet. A pipeline can create one with Checkout ticket branch.</p>}
    {create && <Modal title="New ticket branch" onClose={close} description="Each ticket keeps one working branch per repository and target. Direct pipeline pushes to that target will require review."
      footer={<button className={btnPrimary} disabled={busy || !repo} onClick={() => void submit()}>Create branch</button>}>
      {repos.error || error ? <Alert variant="error">{repos.error || error}</Alert> : null}
      {repo ? <div className="space-y-3 text-sm">
        <label className="block">Repository<select className={inputCls} value={repo.id} onChange={e => { choose(e.target.value); setTarget(""); }}>
          {repos.data?.map(r => <option value={r.id} key={r.id}>{r.name}</option>)}</select></label>
        <label className="block">Target branch<select className={inputCls} value={target || repo.defaultBranch} onChange={e => setTarget(e.target.value)}>
          {repo.branches.map(b => <option key={b.id} value={b.name}>{b.name}</option>)}</select></label>
      </div> : <p className={muted}>Connect and sync a repository first.</p>}
    </Modal>}
    {branch && <Modal title={branch.repository + " → " + branch.target} width="max-w-5xl" onClose={close}>
      {patch.error ? <Alert variant="error">{patch.error}</Alert> : patch.data ? <ReviewPatch patch={patch.data} /> : <Loading />}
      {error && <Alert variant="error">{error}</Alert>}
      {write && !branch.merged && branch.head !== branch.base && !reviews.some(r => r.branch.id === branch.id && !closed(r))
        && <div className="mt-5 flex flex-wrap items-end gap-3">
          <label className="flex-1 text-sm">Required checks · use exact names from your review pipelines
            <input className={inputCls} value={checks} onChange={e => setChecks(e.target.value)} /></label>
          <button className={btnPrimary} disabled={busy || !checks.trim()} onClick={() => void submit()}>Create review</button></div>}
    </Modal>}
  </section>;
}

function DevelopmentSetup(props: Props & { close: () => void }) {
  const { org, project, client, close } = props;
  const { api } = useReviews(props);
  const repos = useResource(() => client.repositories(org.slug, project.id).list(), [project.id]);
  const existing = useResource(() => client.pipelines(org.slug, project.id).list(), [project.id]);
  const [replace, setReplace] = useState(false);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = repos.data?.flatMap(repo => repo.branches.filter(b => b.syncStatus === "synced")
    .map(b => ({ id: b.id, repo, target: b.name }))) ?? [];
  const selected = options.find(b => b.id === choice) ?? options.find(b => b.target === "dev") ?? options[0];
  async function install() {
    if (!selected) return;
    setBusy(true);
    try {
      const remove = replace ? existing.data?.map(({ id, revision }) => ({ id, revision })) : undefined;
      const { boardId } = await api.setup(selected.repo.id, selected.target, remove);
      navigate(paths.board(org.slug, project.productSlug, project.slug, boardId));
    } catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }
  return <Modal title="Set up Flowistry development" onClose={close} width="max-w-lg"
    footer={<button disabled={busy || !selected || !project.agentPoolId || !existing.data} className={btnPrimary} onClick={() => void install()}>{replace ? "Delete old pipelines & set up" : "Create board & pipelines"}</button>}>
    <div className="space-y-4 text-sm">
      <p>Create a Code Implementation board, five project fields and seven editable pipelines. Existing boards stay in place.</p>
      {!!existing.data?.length && <label className="block rounded-lg border border-amber-500/50 p-3">
        <input type="checkbox" className="mr-2" checked={replace} onChange={e => setReplace(e.target.checked)} />
        Permanently delete these {existing.data.length} existing pipelines, their runs and linked actions
        <span className={"mt-1 block max-h-24 overflow-auto " + muted}>{existing.data.map(p => p.name).join(", ")}</span>
      </label>}
      <label className="block">Flowistry repository and target
        <select className={inputCls} value={selected?.id || ""} onChange={e => setChoice(e.target.value)}>
          {options.map(b => <option key={b.id} value={b.id}>{b.repo.name} / {b.target}</option>)}
        </select>
      </label>
      <p>New tickets on this board go to the default model. Small, low-risk bugs can start automatically. Agents can edit files and run commands on your workers.</p>
      <p>Checks use pnpm, the Flowistry workspace and a separate AI reviewer. Failed checks can trigger two revisions. Merging requires human approval and publishes to the selected target. Direct pipeline pushes to this target will be blocked.</p>
      {!project.agentPoolId && <Alert variant="error">Assign an Agent Pool in project settings first.</Alert>}
      {!selected && repos.data && <Alert variant="error">Connect a synced Flowistry repository first.</Alert>}
      {(error || repos.error || existing.error) && <Alert variant="error">{error || repos.error || existing.error}</Alert>}
    </div>
  </Modal>;
}
