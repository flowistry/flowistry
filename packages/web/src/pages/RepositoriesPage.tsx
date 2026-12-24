import { useEffect, useMemo, useState } from "react";
import {
  grants, REPOSITORY_DEFAULT_USERNAMES, REPOSITORY_PROVIDER_LABELS, repositoryProviders,
  type AuthContext, type FlowistryClient, type Organization, type Project, type Repository,
  type RepositoryBranch, type RepositoryProvider, type Secret,
} from "@flowistry/core";
import { navigate, paths } from "../router.js";
import { useResource } from "../useResource.js";
import Alert from "../components/Alert.js";
import DeleteConfirmModal from "../components/DeleteConfirmModal.js";
import RepositoryCodeBrowser from "../components/RepositoryCodeBrowser.js";
import Modal from "../components/Modal.js";
import PageHeader from "../components/PageHeader.js";
import {
  CodeIcon, ErrorIcon, HistoryIcon, PlusIcon, RenameIcon, RepoIcon, RunningIcon, SuccessIcon, TrashIcon,
} from "../components/icons.js";
import {
  apiErrorMessage, btnPrimary, btnSecondary, formatRelative, inputCls, Loading,
} from "../components/ui.js";

interface Props { client: FlowistryClient; ctx: AuthContext; org: Organization; project: Project; repositoryId?: string | undefined; }

type ReposApi = ReturnType<FlowistryClient["repositories"]>;

const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900";
const labelCls = "block text-sm font-medium text-slate-700 dark:text-neutral-300";
const smallBtn = "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-default disabled:opacity-40 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800";

function shortSha(sha: string | null): string {
  return sha === null ? "—" : sha.slice(0, 7);
}

function repoErrorMessage(repo: Repository): string | null {
  return repo.branches.find(branch => branch.syncError !== null)?.syncError ?? null;
}

/**
 * Project repository connectors. Each connector owns a local bare mirror and a selected set of
 * tracked branches that a background loop keeps fresh for agents and code lookup.
 */
export default function RepositoriesPage({ client, ctx, org, project, repositoryId }: Props) {
  const api = useMemo(() => client.repositories(org.slug, project.id), [client, org.slug, project.id]);
  const canWrite = grants(ctx.permissions, "repo:write");
  const canReadSecrets = grants(ctx.permissions, "secret:read");
  const repos = useResource(api.list, [api]);
  const secrets = useResource(async (): Promise<Secret[]> => {
    if (!canReadSecrets) return [];
    const [orgSecrets, projectSecrets] = await Promise.all([
      client.secrets(org.slug).list(),
      client.projectSecrets(org.slug, project.id).list(),
    ]);
    return [...orgSecrets.map(secret => ({ ...secret, scope: "organization" as const })),
      ...projectSecrets.map(secret => ({ ...secret, scope: "project" as const }))];
  }, [client, org.slug, project.id, canReadSecrets]);

  const [modal, setModal] = useState<
    | { kind: "create" }
    | { kind: "edit"; repo: Repository }
    | { kind: "branches"; repo: Repository }
    | { kind: "delete"; repo: Repository }
    | null
  >(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pageNotice, setPageNotice] = useState<{ kind: "error" | "info"; text: string } | null>(null);

  // Reflect background branch refreshes without requiring a manual reload.
  useEffect(() => {
    const timer = window.setInterval(() => repos.reload(), 30_000);
    return () => window.clearInterval(timer);
  }, [repos.reload]);

  const secretList = secrets.data ?? [];

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setActionError(null);
    try { await action(); repos.reload(); setModal(null); }
    catch (err) { setActionError(apiErrorMessage(err)); }
    finally { setBusy(false); }
  }

  async function syncNow(repo: Repository) {
    setSyncingId(repo.id);
    setPageNotice(null);
    try {
      const result = await api.sync(repo.id);
      repos.reload();
      if (result.error !== null) setPageNotice({ kind: "error", text: `${repo.name}: ${result.error}` });
    } catch (err) {
      setPageNotice({ kind: "error", text: apiErrorMessage(err) });
    } finally {
      setSyncingId(null);
    }
  }

  function closeModal() {
    if (!busy) { setModal(null); setActionError(null); }
  }

  const managePath = paths.repositoryManage(org.slug, project.productSlug, project.slug);
  const isManageView = repositoryId === "manage";

  function openRepository(repositoryIdToOpen: string) {
    try { sessionStorage.setItem(`flowistry:repo-selected:${project.id}`, repositoryIdToOpen); } catch { /* optional */ }
    navigate(paths.repository(org.slug, project.productSlug, project.slug, repositoryIdToOpen));
  }

  if (repositoryId !== undefined && !isManageView) {
    if (repos.error !== null) return <div className="p-6"><Alert variant="error">{repos.error}</Alert></div>;
    if (repos.data === undefined) return <Loading label="Loading repository code…" />;
    const repo = repos.data.find(entry => entry.id === repositoryId);
    if (repo === undefined) return <div className="space-y-3 p-6">
      <Alert variant="error">Repository not found. It may have been deleted.</Alert>
      <button className={btnSecondary} onClick={() => navigate(managePath)}>Manage repositories</button>
    </div>;
    return <RepositoryCodeBrowser key={repo.id} client={client} org={org} project={project} repo={repo}
      repos={repos.data} canSync={canWrite} syncing={syncingId === repo.id} onSync={() => void syncNow(repo)}
      onSelectRepository={openRepository} onManage={() => navigate(managePath)} />;
  }

  // `/repos` opens the code browser by default for the last used (or first) repository.
  if (repositoryId === undefined) {
    if (repos.error !== null) return <div className="p-6"><Alert variant="error">{repos.error}</Alert></div>;
    if (repos.data === undefined) return <Loading label="Loading repository code…" />;
    if (repos.data.length > 0) {
      let remembered: string | null = null;
      try { remembered = sessionStorage.getItem(`flowistry:repo-selected:${project.id}`); } catch { /* optional */ }
      const repo = repos.data.find(entry => entry.id === remembered) ?? repos.data[0]!;
      return <RepositoryCodeBrowser key={repo.id} client={client} org={org} project={project} repo={repo}
        repos={repos.data} canSync={canWrite} syncing={syncingId === repo.id} onSync={() => void syncNow(repo)}
        onSelectRepository={openRepository} onManage={() => navigate(managePath)} />;
    }
  }

  return <>
    <PageHeader icon={RepoIcon}
      crumbs={[{ label: org.name, to: paths.org(org.slug) }, { label: "Products", to: paths.org(org.slug, "projects") }, { label: project.productName, to: paths.product(org.slug, project.productSlug) },
        { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) }, { label: "Repos" }]}
      title="Repositories"
      subtitle={canWrite
        ? `Connect project repositories and keep their tracked branches cached locally for agents.`
        : `Repositories connected to ${project.name}.`}
      actions={canWrite ? <button className={btnPrimary} onClick={() => { setActionError(null); setModal({ kind: "create" }); }}>
        <PlusIcon aria-hidden="true" className="size-4" />Connect repository
      </button> : undefined}
    />

    <div className="space-y-4 px-4 py-6 sm:px-8">
      <p className="max-w-3xl text-sm text-slate-500 dark:text-neutral-400">
        Flowistry keeps a bare local cache of each connector. Only the branches you select are fetched,
        and every selected branch is refreshed automatically so agents always read the current commit
        from the cache without touching a host working tree.
      </p>

      {pageNotice !== null && <Alert variant={pageNotice.kind} className="max-w-3xl">{pageNotice.text}</Alert>}
      {repos.error !== null ? <Alert variant="error">{repos.error}</Alert>
        : repos.data === undefined ? <Loading label="Loading repositories…" />
        : repos.data.length === 0 ? (
          <div className={`${card} max-w-3xl`}>
            <div className="flex flex-col items-center py-8 text-center">
              <RepoIcon aria-hidden="true" className="size-9 text-slate-300 dark:text-neutral-600" />
              <h2 className="mt-3 text-base font-semibold">No repositories connected</h2>
              <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-neutral-400">
                Connect a GitHub, GitLab, Bitbucket or generic HTTPS repository. Use a secret from this
                project or your organization for private repos.
              </p>
              {canWrite && <button className={`${btnPrimary} mt-5`} onClick={() => setModal({ kind: "create" })}>
                <PlusIcon aria-hidden="true" className="size-4" />Connect repository
              </button>}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {repos.data.map(repo => <RepositoryCard key={repo.id} repo={repo} secrets={secretList}
              syncing={syncingId === repo.id} canWrite={canWrite}
              onSync={() => void syncNow(repo)}
              onOpen={() => navigate(paths.repository(org.slug, project.productSlug, project.slug, repo.id))}
              onEdit={() => { setActionError(null); setModal({ kind: "edit", repo }); }}
              onBranches={() => { setActionError(null); setModal({ kind: "branches", repo }); }}
              onDelete={() => { setActionError(null); setModal({ kind: "delete", repo }); }} />)}
          </div>
        )}
    </div>

    {modal?.kind === "create" && <RepositoryFormModal mode="create" api={api} secrets={secretList}
      canReadSecrets={canReadSecrets} busy={busy} error={actionError} onClose={closeModal}
      onSave={input => run(async () => {
        const created = await api.create({
          name: input.name, provider: input.provider, url: input.url, defaultBranch: input.defaultBranch,
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(typeof input.authUsername === "string" && input.authUsername !== "" ? { authUsername: input.authUsername } : {}),
          secretId: input.secretId ?? null,
        });
        const error = repoErrorMessage(created);
        if (error !== null) setPageNotice({ kind: "error", text: `${created.name}: ${error}` });
      })} />}

    {modal?.kind === "edit" && <RepositoryFormModal mode="edit" api={api} secrets={secretList}
      canReadSecrets={canReadSecrets} repo={modal.repo} busy={busy} error={actionError} onClose={closeModal}
      onSave={input => run(async () => {
        const updated = await api.update(modal.repo.id, input);
        const error = repoErrorMessage(updated);
        if (error !== null) setPageNotice({ kind: "error", text: `${updated.name}: ${error}` });
      })} />}

    {modal?.kind === "branches" && <BranchesModal api={api} repo={modal.repo} busy={busy} error={actionError}
      onClose={closeModal}
      onSave={branches => run(async () => {
        const updated = await api.setBranches(modal.repo.id, { branches });
        const error = repoErrorMessage(updated);
        if (error !== null) setPageNotice({ kind: "error", text: `${updated.name}: ${error}` });
      })} />}

    {modal?.kind === "delete" && <DeleteConfirmModal
      title="Delete repository connector"
      entitySlug={modal.repo.name}
      description={`“${modal.repo.name}” and its local cache will be removed from Flowistry.`}
      warning="Tracked branches and the cached mirror are deleted locally. The remote repository is never modified."
      confirmLabel="Delete connector"
      busy={busy}
      error={actionError}
      onClose={closeModal}
      onConfirm={() => void run(async () => { await api.remove(modal.repo.id); })}
    />}
  </>;
}

function RepositoryCard({ repo, secrets, syncing, canWrite, onSync, onOpen, onEdit, onBranches, onDelete }: {
  repo: Repository; secrets: Secret[]; syncing: boolean; canWrite: boolean;
  onSync: () => void; onOpen: () => void; onEdit: () => void; onBranches: () => void; onDelete: () => void;
}) {
  const secret = repo.secretId === null ? null : secrets.find(entry => entry.id === repo.secretId) ?? null;
  const anyError = repo.branches.some(branch => branch.syncStatus === "error");
  return <section className={card}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{repo.name}</h2>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">
            {REPOSITORY_PROVIDER_LABELS[repo.provider]}
          </span>
          {anyError
            ? <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-500/10 dark:text-red-400">
              <ErrorIcon aria-hidden="true" className="size-3" />Sync issue</span>
            : <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400">
              <SuccessIcon aria-hidden="true" className="size-3" />Cache ready</span>}
        </div>
        {repo.description !== "" && <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">{repo.description}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-neutral-400">
          <a className="max-w-[36rem] truncate font-mono text-indigo-600 hover:underline dark:text-indigo-400"
            href={repo.url} target="_blank" rel="noreferrer">{repo.url}</a>
          <span>Default branch <code className="font-mono text-slate-700 dark:text-neutral-300">{repo.defaultBranch}</code></span>
          <span>
            {repo.secretId === null
              ? "Public / no credential"
              : secret === null
                ? "Credential configured"
                : <>Credential <code className="font-mono text-slate-700 dark:text-neutral-300">{secret.name}</code></>}
          </span>
          <span>Cached locally · kept up to date automatically</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button className={smallBtn} onClick={onOpen} title="Browse files and code from the local cache">
          <CodeIcon aria-hidden="true" className="size-3.5" />View code
        </button>
        {canWrite && <>
          <button className={smallBtn} disabled={syncing} onClick={onSync}>
            <RunningIcon aria-hidden="true" className={`size-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing…" : "Sync now"}
          </button>
          <button className={smallBtn} onClick={onBranches}>
            <HistoryIcon aria-hidden="true" className="size-3.5" />Branches
          </button>
          <button className={smallBtn} onClick={onEdit}>
            <RenameIcon aria-hidden="true" className="size-3.5" />Edit
          </button>
          <button className={`${smallBtn} text-red-600 hover:border-red-300 hover:bg-red-50 dark:text-red-400 dark:hover:border-red-500/40 dark:hover:bg-red-500/10`} onClick={onDelete}>
            <TrashIcon aria-hidden="true" className="size-3.5" />Delete
          </button>
        </>}
      </div>
    </div>

    <div className="mt-4 overflow-x-auto">
      <table className="w-full min-w-[42rem] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-neutral-700 dark:text-neutral-400">
            <th className="py-2 pr-4 font-semibold">Tracked branch</th>
            <th className="py-2 pr-4 font-semibold">Cached tip</th>
            <th className="py-2 pr-4 font-semibold">Status</th>
            <th className="py-2 pr-4 font-semibold">Last synced</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-neutral-800">
          {repo.branches.map(branch => <BranchRow key={branch.id} branch={branch} />)}
        </tbody>
      </table>
    </div>

    {(repo.runBranches?.length ?? 0) > 0 && <div className="mt-4">
      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">Run branches</h3>
      <p className="mb-2 text-xs text-slate-500 dark:text-neutral-400">
        Branches committed and pushed by pipeline runs into the local cache. They are preserved across syncs and available in the code browser.
      </p>
      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-neutral-800">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:border-neutral-700 dark:bg-neutral-800/50 dark:text-neutral-400">
              <th className="px-3 py-2 font-semibold">Branch</th>
              <th className="px-3 py-2 font-semibold">Run</th>
              <th className="px-3 py-2 font-semibold">Cached tip</th>
              <th className="px-3 py-2 font-semibold">Committed</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-neutral-800">
            {repo.runBranches!.map(branch => <tr key={branch.ref}>
              <td className="px-3 py-2 align-top">
                <code className="font-mono text-xs font-medium text-slate-900 dark:text-neutral-100" title={branch.ref}>{branch.name}</code>
              </td>
              <td className="px-3 py-2 align-top font-mono text-xs text-slate-600 dark:text-neutral-300" title={branch.runId}>{branch.runId.slice(0, 8)}</td>
              <td className="px-3 py-2 align-top font-mono text-xs text-slate-600 dark:text-neutral-300" title={branch.commitSha}>{shortSha(branch.commitSha)}</td>
              <td className="whitespace-nowrap px-3 py-2 align-top text-xs text-slate-500 dark:text-neutral-400"
                title={branch.committedAt === null ? undefined : new Date(branch.committedAt).toLocaleString()}>
                {branch.committedAt === null ? "—" : formatRelative(branch.committedAt)}
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </div>}
  </section>;
}

function BranchRow({ branch }: { branch: RepositoryBranch }) {
  return <tr>
    <td className="py-2.5 pr-4 align-top">
      <span className="flex flex-wrap items-center gap-1.5">
        <code className="font-mono text-xs font-medium text-slate-900 dark:text-neutral-100">{branch.name}</code>
        {branch.isDefault && <span className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">default</span>}
      </span>
    </td>
    <td className="py-2.5 pr-4 align-top font-mono text-xs text-slate-600 dark:text-neutral-300" title={branch.lastCommitSha ?? undefined}>
      {shortSha(branch.lastCommitSha)}
    </td>
    <td className="py-2.5 pr-4 align-top">
      {branch.syncStatus === "synced" && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400">
        <SuccessIcon aria-hidden="true" className="size-3" />Synced</span>}
      {branch.syncStatus === "pending" && <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">
        <RunningIcon aria-hidden="true" className="size-3 animate-spin" />Pending</span>}
      {branch.syncStatus === "error" && <div>
        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:bg-red-500/10 dark:text-red-400">
          <ErrorIcon aria-hidden="true" className="size-3" />Error</span>
        {branch.syncError !== null && <p className="mt-1 max-w-md text-xs text-red-700 dark:text-red-400">{branch.syncError}</p>}
      </div>}
    </td>
    <td className="whitespace-nowrap py-2.5 pr-4 align-top text-xs text-slate-500 dark:text-neutral-400"
      title={branch.lastSyncedAt === null ? undefined : new Date(branch.lastSyncedAt).toLocaleString()}>
      {branch.lastSyncedAt === null ? "Never" : formatRelative(branch.lastSyncedAt)}
    </td>
  </tr>;
}

type RepoSecret = Secret & { scope?: "organization" | "project" };

function SecretPicker({ value, onChange, secrets, canReadSecrets, disabled }: {
  value: string; onChange: (value: string) => void;
  secrets: RepoSecret[]; canReadSecrets: boolean; disabled: boolean;
}) {
  if (!canReadSecrets) return <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-neutral-800/60 dark:text-neutral-400">
    Selecting a credential requires the <code className="font-mono">secret:read</code> permission. The connector
    can still be saved for a public repository or with its existing credential kept.
  </div>;
  const orgSecrets = secrets.filter(secret => secret.scope !== "project");
  const projectSecrets = secrets.filter(secret => secret.scope === "project");
  return <select className={inputCls} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
    <option value="">No credential (public repository)</option>
    {orgSecrets.length > 0 && <optgroup label="Organization secrets">
      {orgSecrets.map(secret => <option key={secret.id} value={secret.id}>{secret.name}</option>)}
    </optgroup>}
    {projectSecrets.length > 0 && <optgroup label="Project secrets">
      {projectSecrets.map(secret => <option key={secret.id} value={secret.id}>{secret.name}</option>)}
    </optgroup>}
  </select>;
}

interface RepositoryFormValue {
  name: string;
  description?: string;
  provider: RepositoryProvider;
  url: string;
  authUsername?: string | null;
  secretId?: string | null;
  defaultBranch: string;
}

/** Turns a common SSH/scp-style clone URL into its HTTPS equivalent for pasted GitHub/GitLab remotes. */
function httpsForSshClone(raw: string): string | null {
  const value = raw.trim();
  if (value === "") return null;
  const scp = /^[^@\s]+@([A-Za-z0-9.-]+):([^?#\s]+)$/.exec(value);
  if (scp !== null) return `https://${scp[1]}/${scp[2]!.replace(/^\/+/, "")}`;
  if (/^ssh:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      const path = parsed.pathname.replace(/^\/+/, "");
      return path === "" ? null : `https://${parsed.hostname}/${path}`;
    } catch { return null; }
  }
  return null;
}

/** Human-readable reason a clone URL cannot be used, or null when it is a valid http(s) clone URL. */
function cloneUrlProblem(raw: string): string | null {
  const value = raw.trim();
  if (value === "") return "Enter the HTTPS clone URL.";
  if (/^[^@\s]+@[^:\s]+:/.test(value) || /^ssh:\/\//i.test(value))
    return "SSH clone URLs are not supported. Use the HTTPS clone URL instead.";
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
      return "Use an http(s) clone URL, not a " + parsed.protocol + " URL.";
    if (parsed.username !== "" || parsed.password !== "")
      return "Remove the username and password from the URL; pick a credential secret below instead.";
    if (parsed.search !== "" || parsed.hash !== "")
      return "Remove the query and hash from the clone URL.";
    return null;
  } catch {
    return "Enter a valid HTTPS clone URL, for example https://github.com/acme/app.git.";
  }
}

function RepositoryFormModal({ mode, api, secrets, canReadSecrets, repo, busy, error, onClose, onSave }: {
  mode: "create" | "edit";
  api: ReposApi;
  secrets: RepoSecret[];
  canReadSecrets: boolean;
  repo?: Repository;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (input: RepositoryFormValue) => Promise<void>;
}) {
  const [name, setName] = useState(repo?.name ?? "");
  const [description, setDescription] = useState(repo?.description ?? "");
  const [provider, setProvider] = useState<RepositoryProvider>(repo?.provider ?? "github");
  const [url, setUrl] = useState(repo?.url ?? "");
  const [authUsername, setAuthUsername] = useState(repo?.authUsername ?? "");
  const [secretId, setSecretId] = useState(repo?.secretId ?? "");
  const [defaultBranch, setDefaultBranch] = useState(repo?.defaultBranch ?? "");
  const [discovered, setDiscovered] = useState<string[]>(() => repo?.branches.map(branch => branch.name) ?? []);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [branchError, setBranchError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const trimmedUrl = url.trim();
  const urlProblem = cloneUrlProblem(trimmedUrl);
  const urlValid = urlProblem === null;
  const suggestedHttps = urlValid ? null : httpsForSshClone(trimmedUrl);
  const nameValid = name.trim() !== "" && name.trim().length <= 100;
  const defaultValid = defaultBranch !== "" && discovered.includes(defaultBranch);
  const valid = nameValid && urlValid && defaultValid;

  function setCloneUrl(next: string): void {
    setUrl(next);
    setDiscovered([]);
    setDefaultBranch("");
    setBranchError(null);
  }

  async function loadBranches() {
    setTouched(true);
    if (!urlValid) return;
    setLoadingBranches(true);
    setBranchError(null);
    try {
      const payload = {
        provider, url: trimmedUrl,
        ...(authUsername.trim() !== "" ? { authUsername: authUsername.trim() } : {}),
        ...(secretId !== "" ? { secretId } : { secretId: null }),
      };
      const result = mode === "edit" && repo !== undefined && repo.url === trimmedUrl && repo.provider === provider
        && (repo.secretId ?? "") === secretId && (repo.authUsername ?? "") === authUsername.trim()
        ? await api.remoteBranches(repo.id)
        : await api.discoverBranches(payload);
      setDiscovered(result.branches);
      if (result.defaultBranch !== null && result.branches.includes(result.defaultBranch)) {
        setDefaultBranch(result.defaultBranch);
      } else if (defaultBranch === "" || !result.branches.includes(defaultBranch)) {
        setDefaultBranch(result.branches[0] ?? "");
      }
    } catch (err) {
      setBranchError(apiErrorMessage(err));
    } finally {
      setLoadingBranches(false);
    }
  }

  function save() {
    setTouched(true);
    if (!valid || busy) return;
    const common: RepositoryFormValue = {
      name: name.trim(),
      ...(description.trim() !== "" ? { description: description.trim() } : {}),
      provider, url: trimmedUrl,
      ...(authUsername.trim() !== ""
        ? { authUsername: authUsername.trim() }
        : mode === "edit" ? { authUsername: null } : {}),
      ...(canReadSecrets ? { secretId: secretId === "" ? null : secretId } : {}),
      defaultBranch,
    };
    void onSave(common);
  }

  return <Modal title={mode === "create" ? "Connect repository" : `Edit ${repo?.name ?? "repository"}`}
    description="The clone URL never stores credentials. A selected secret is resolved only while Git syncs the local cache."
    onClose={onClose} width="max-w-xl"
    footer={<><button className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy || !valid} onClick={save}>
        {busy ? (mode === "create" ? "Connecting…" : "Saving…") : mode === "create" ? "Connect repository" : "Save changes"}
      </button></>}>
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelCls}>Name
          <input className={`${inputCls} mt-1`} autoFocus maxLength={100} disabled={busy} value={name}
            placeholder="frontend-app" onChange={e => setName(e.target.value)} /></label>
        <label className={labelCls}>Provider
          <select className={`${inputCls} mt-1`} disabled={busy} value={provider}
            onChange={e => { setProvider(e.target.value as RepositoryProvider); setDiscovered([]); setDefaultBranch(""); }}>
            {repositoryProviders.map(id => <option key={id} value={id}>{REPOSITORY_PROVIDER_LABELS[id]}</option>)}
          </select></label>
      </div>
      <label className={labelCls}>Clone URL (HTTPS)
        <input className={`${inputCls} mt-1 font-mono text-xs`} disabled={busy} maxLength={2048} value={url}
          placeholder="https://github.com/acme/app.git" spellCheck={false}
          onBlur={() => setTouched(true)}
          onChange={e => setCloneUrl(e.target.value)} /></label>
      {trimmedUrl !== "" && urlProblem !== null && <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
        <p>{urlProblem}</p>
        {suggestedHttps !== null && <div className="mt-2 flex flex-wrap items-center gap-2">
          <code className="min-w-0 break-all rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-amber-900/40">{suggestedHttps}</code>
          <button type="button" className={smallBtn} disabled={busy}
            onClick={() => { setCloneUrl(suggestedHttps); setTouched(false); }}>Use HTTPS URL</button>
        </div>}
      </div>}
      <label className={labelCls}>Description <span className="text-slate-400 dark:text-neutral-500">(optional)</span>
        <input className={`${inputCls} mt-1`} maxLength={500} disabled={busy} value={description}
          placeholder="What this repository contains" onChange={e => setDescription(e.target.value)} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelCls}>Auth username <span className="text-slate-400 dark:text-neutral-500">(optional)</span>
          <input className={`${inputCls} mt-1 font-mono text-xs`} maxLength={100} disabled={busy} value={authUsername}
            placeholder={REPOSITORY_DEFAULT_USERNAMES[provider]}
            onChange={e => setAuthUsername(e.target.value)} /></label>
        <label className={labelCls}>Credential secret
          <div className="mt-1"><SecretPicker value={secretId} onChange={setSecretId} secrets={secrets}
            canReadSecrets={canReadSecrets} disabled={busy} /></div></label>
      </div>
      <div className="rounded-lg border border-slate-200 p-3 dark:border-neutral-700">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-medium text-slate-700 dark:text-neutral-200">Default branch</p>
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              Load branches from the remote, then pick the branch agents use by default.
            </p>
          </div>
          <button type="button" className={btnSecondary} disabled={busy || loadingBranches} onClick={() => void loadBranches()}>
            {loadingBranches ? "Loading…" : "Load branches"}
          </button>
        </div>
        {branchError !== null && <Alert variant="error" className="mt-3">{branchError}</Alert>}
        {touched && trimmedUrl === "" && <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
          Enter the HTTPS clone URL first.
        </p>}
        <label className={`${labelCls} mt-3 block`}>Default branch
          <select className={`${inputCls} mt-1 font-mono text-xs`} disabled={busy || loadingBranches || discovered.length === 0}
            value={defaultBranch} onChange={e => setDefaultBranch(e.target.value)}>
            {discovered.length === 0
              ? <option value="">{loadingBranches ? "Loading remote branches…" : "Load branches first"}</option>
              : discovered.map(branch => <option key={branch} value={branch}>{branch}</option>)}
          </select>
        </label>
        {discovered.length === 0 && !loadingBranches && branchError === null && <p className="mt-1.5 text-xs text-slate-400 dark:text-neutral-500">
          You can also select more tracked branches after the connector is saved.
        </p>}
      </div>
      {error !== null && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}

function BranchesModal({ api, repo, busy, error, onClose, onSave }: {
  api: ReposApi; repo: Repository; busy: boolean; error: string | null;
  onClose: () => void; onSave: (branches: string[]) => Promise<void>;
}) {
  const remote = useResource(() => api.remoteBranches(repo.id), [api, repo.id]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(repo.branches.map(branch => branch.name)));
  const [filter, setFilter] = useState("");
  const allBranches = useMemo(() => {
    const names = new Set<string>([...repo.branches.map(branch => branch.name), ...(remote.data?.branches ?? [])]);
    return [...names].sort((a, b) => (a === repo.defaultBranch ? -1 : b === repo.defaultBranch ? 1 : a.localeCompare(b)));
  }, [remote.data, repo.branches, repo.defaultBranch]);
  const visible = allBranches.filter(name => filter.trim() === "" || name.toLowerCase().includes(filter.trim().toLowerCase()));

  function toggle(name: string) {
    if (name === repo.defaultBranch) return;
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  return <Modal title={`Tracked branches · ${repo.name}`}
    description="Every selected branch is fetched into the local cache and kept up to date by the sync loop. Unselected branches are never cached."
    onClose={onClose} width="max-w-lg"
    footer={<><button className={btnSecondary} disabled={busy} onClick={onClose}>Cancel</button>
      <button className={btnPrimary} disabled={busy || selected.size === 0 || !selected.has(repo.defaultBranch)}
        onClick={() => void onSave([...selected].sort((a, b) => a.localeCompare(b)))}>
        {busy ? "Saving…" : `Save ${selected.size} branch${selected.size === 1 ? "" : "es"}`}
      </button></>}>
    <div className="space-y-3">
      {remote.error !== null && <Alert variant="error">{remote.error}</Alert>}
      {remote.data === undefined && remote.error === null && <Loading label="Loading remote branches…" />}
      <label className="block text-sm">Filter branches
        <input className={`${inputCls} mt-1`} value={filter} placeholder="Search branch names"
          onChange={e => setFilter(e.target.value)} /></label>
      <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 dark:border-neutral-700">
        {visible.length === 0
          ? <p className="px-3 py-4 text-sm text-slate-500 dark:text-neutral-400">No branches match.</p>
          : <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
            {visible.map(name => {
              const isDefault = name === repo.defaultBranch;
              const checked = isDefault || selected.has(name);
              return <li key={name}>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-neutral-800">
                  <input type="checkbox" checked={checked} disabled={isDefault || busy} onChange={() => toggle(name)} />
                  <code className="min-w-0 flex-1 truncate font-mono text-xs text-slate-800 dark:text-neutral-200">{name}</code>
                  {isDefault && <span className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">default</span>}
                </label>
              </li>;
            })}
          </ul>}
      </div>
      {remote.data !== undefined && remote.data.branches.length > 0 && <p className="text-xs text-slate-500 dark:text-neutral-400">
        {remote.data.branches.length} remote branch{remote.data.branches.length === 1 ? "" : "es"} found. The default branch{" "}
        <code className="font-mono">{repo.defaultBranch}</code> is always tracked.
      </p>}
      {error !== null && <Alert variant="error">{error}</Alert>}
    </div>
  </Modal>;
}
