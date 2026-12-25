import { useEffect, useMemo, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { grants, type AgentManagerInfo, type AgentPool, type AuthContext, type FlowistryClient, type Role, type User } from "@flowistry/core";
import { paths } from "../router.js";
import { useResource } from "../useResource.js";
import { currentTheme, setTheme, type Theme } from "../theme.js";
import Alert from "../components/Alert.js";
import PageHeader from "../components/PageHeader.js";
import LlmProvidersPanel from "../components/LlmProvidersPanel.js";
import { ActivityIcon, CheckIcon, CopyIcon, InfoIcon, MoonIcon, PlusIcon, RefreshIcon, SettingsIcon, Settings2Icon, SparklesIcon, SunIcon, TrashIcon, UserIcon, UsersIcon } from "../components/icons.js";
import { apiErrorMessage, btnDanger, btnPrimary, btnSecondary, formatRelative, inputCls, Loading } from "../components/ui.js";

interface Props { client: FlowistryClient; ctx: AuthContext; }

/** Flowistry-wide settings: appearance, user & role administration, about. */
export default function GlobalSettingsPage({ client, ctx }: Props) {
  const tabs: { id: string; label: string; icon: LucideIcon }[] = [
    { id: "appearance", label: "Appearance", icon: Settings2Icon },
    ...(grants(ctx.permissions, "settings:read") ? [{ id: "llm", label: "LLM", icon: SparklesIcon }] : []),
    ...(grants(ctx.permissions, "settings:read") ? [{ id: "agent-pools", label: "Agent Pools", icon: ActivityIcon }] : []),
    ...(grants(ctx.permissions, "user:read") ? [{ id: "users", label: "Users", icon: UsersIcon }] : []),
    ...(grants(ctx.permissions, "role:read") ? [{ id: "roles", label: "Roles", icon: UserIcon }] : []),
    { id: "about", label: "About", icon: InfoIcon },
  ];
  const [tab, setTab] = useState("appearance");
  const shown = tabs.some(t => t.id === tab) ? tab : "appearance";
  return <>
    <PageHeader icon={SettingsIcon}
      crumbs={[{ label: "Organizations", to: paths.orgs() }, { label: "Settings" }]}
      title="Flowistry Settings" subtitle="Instance-wide configuration." />
    <nav aria-label="Settings sections" className="border-b border-slate-200 dark:border-neutral-800">
      <div className="flex gap-1 px-4 sm:px-8">
        {tabs.map(t => <button key={t.id} aria-current={shown === t.id ? "page" : undefined} onClick={() => setTab(t.id)}
          className={`-mb-px flex cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
            shown === t.id
              ? "border-indigo-500 text-indigo-600 dark:text-indigo-400"
              : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700 dark:text-neutral-400 dark:hover:border-neutral-600 dark:hover:text-neutral-200"}`}>
          <t.icon aria-hidden="true" className="size-4" />{t.label}
        </button>)}
      </div>
    </nav>
    <div className="px-4 py-6 sm:px-8">
      {shown === "appearance" && <AppearancePanel />}
      {shown === "llm" && <LlmProvidersPanel client={client} canWrite={grants(ctx.permissions, "settings:write")} />}
      {shown === "agent-pools" && <AgentPoolsPanel client={client} canWrite={grants(ctx.permissions, "settings:write")} />}
      {shown === "users" && <UsersPanel client={client} />}
      {shown === "roles" && <RolesPanel client={client} />}
      {shown === "about" && <AboutPanel />}
    </div>
  </>;
}

const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900";

function AppearancePanel() {
  const [theme, setLocal] = useState<Theme>(() => currentTheme());
  const options: { value: Theme; label: string; icon: LucideIcon }[] = [
    { value: "light", label: "Light", icon: SunIcon },
    { value: "dark", label: "Dark", icon: MoonIcon },
  ];
  return <section className={card}>
    <h2 className="text-lg font-semibold">Theme</h2>
    <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">
      Applies instantly and is remembered in this browser. Dark is the default.
    </p>
    <div role="radiogroup" aria-label="Theme" className="mt-4 flex gap-2">
      {options.map(o => <button key={o.value} role="radio" aria-checked={theme === o.value}
        onClick={() => { setLocal(o.value); setTheme(o.value); }}
        className={`flex h-16 w-36 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border text-sm font-medium transition-colors ${
          theme === o.value
            ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300"
            : "border-slate-200 text-slate-600 hover:border-slate-300 dark:border-neutral-700 dark:text-neutral-300 dark:hover:border-neutral-600"}`}>
        <o.icon aria-hidden="true" className="size-4" />{o.label}
      </button>)}
    </div>
  </section>;
}

const runnerStatusStyle: Record<"starting" | "ready" | "busy", string> = {
  starting: "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300",
  ready: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
  busy: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
};

const managerStatusStyle: Record<AgentManagerInfo["status"], string> = {
  healthy: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
  degraded: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
  draining: "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-300",
  offline: "bg-slate-100 text-slate-500 dark:bg-neutral-800 dark:text-neutral-400",
};

/** Global Agent Pools and the Agent Managers enrolled in them. */
function AgentPoolsPanel({ client, canWrite }: { client: FlowistryClient; canWrite: boolean }) {
  const api = useMemo(() => client.agentPools(), [client]);
  const pools = useResource(() => api.list(), [api]);
  const managers = useResource(() => api.managers(), [api]);
  const [issued, setIssued] = useState<{ label: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");

  const reload = () => { pools.reload(); managers.reload(); };
  useEffect(() => {
    const timer = window.setInterval(reload, 5_000);
    return () => window.clearInterval(timer);
  }, [pools.reload, managers.reload]);

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key); setError("");
    try { await action(); reload(); }
    catch (err) { setError(apiErrorMessage(err)); }
    finally { setBusy(""); }
  }
  async function copyToken() {
    if (issued === null) return;
    try { await navigator.clipboard.writeText(issued.token); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { /* clipboard may be unavailable over HTTP */ }
  }
  function startEdit(pool: AgentPool) {
    setEditingId(pool.id); setEditName(pool.name); setEditDescription(pool.description); setError("");
  }

  const errorText = error || pools.error || managers.error;
  return <div className="space-y-5">
    {errorText !== null && errorText !== "" && <Alert variant="error">{errorText}</Alert>}
    {issued !== null && <section className={`${card} max-w-3xl border-amber-300 bg-amber-50/50 dark:border-amber-500/40 dark:bg-amber-500/5`}>
      <h2 className="text-base font-semibold">Enrollment token for “{issued.label}”</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-neutral-300">
        Copy this now — it is only shown once. Set it on each Agent Manager VM as <code className="font-mono">AGENT_ENROLLMENT_TOKEN</code>.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 break-all rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-neutral-700 dark:bg-neutral-900">{issued.token}</code>
        <button type="button" className={btnSecondary} onClick={() => void copyToken()}>
          {copied ? <CheckIcon aria-hidden="true" className="size-4" /> : <CopyIcon aria-hidden="true" className="size-4" />}
          {copied ? "Copied" : "Copy"}</button>
        <button type="button" className={btnSecondary} onClick={() => { setIssued(null); setCopied(false); }}>Dismiss</button>
      </div>
    </section>}

    {canWrite && <section className={`${card} max-w-3xl`}>
      <h2 className="text-lg font-semibold">New Agent Pool</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">
        Pools group runner VMs by trust/capabilities. Every project dispatches to one pool; create a pool, copy its
        enrollment token and start an Agent Manager with it.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_auto] sm:items-end">
        <label className="block text-sm">Name
          <input className={`${inputCls} mt-1`} maxLength={80} disabled={busy !== ""} value={name}
            placeholder="node-builders" onChange={e => setName(e.target.value)} /></label>
        <label className="block text-sm">Description
          <input className={`${inputCls} mt-1`} maxLength={1000} disabled={busy !== ""} value={description}
            placeholder="Optional" onChange={e => setDescription(e.target.value)} /></label>
        <button className={btnPrimary} disabled={busy !== "" || name.trim() === ""} onClick={() => void run("create", async () => {
          const created = await api.create({ name: name.trim(), ...(description.trim() !== "" ? { description: description.trim() } : {}) });
          setName(""); setDescription("");
          setIssued({ label: created.pool.name, token: created.enrollmentToken });
        })}>
          <PlusIcon aria-hidden="true" className="size-4" />{busy === "create" ? "Creating…" : "Create pool"}</button>
      </div>
    </section>}

    {!pools.data && !pools.error && <section className={card}><Loading label="Loading Agent Pools…" /></section>}
    {pools.data !== undefined && <section className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">Agent Pools</h2>
        <span className="text-xs text-slate-400 dark:text-neutral-500">{pools.data.items.length}</span>
      </div>
      {pools.data.items.length === 0
        ? <p className="mt-2 text-sm text-slate-400 dark:text-neutral-500">No Agent Pools yet.</p>
        : <ul className="mt-4 divide-y divide-slate-100 dark:divide-neutral-800">
          {pools.data.items.map(pool => <li key={pool.id} className="py-3 first:pt-0 last:pb-0">
            {editingId === pool.id
              ? <div className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] sm:items-end">
                <label className="block text-sm">Name
                  <input className={`${inputCls} mt-1`} maxLength={80} value={editName} onChange={e => setEditName(e.target.value)} /></label>
                <label className="block text-sm">Description
                  <input className={`${inputCls} mt-1`} maxLength={1000} value={editDescription} onChange={e => setEditDescription(e.target.value)} /></label>
                <div className="flex gap-2">
                  <button className={btnSecondary} disabled={busy !== ""} onClick={() => setEditingId(null)}>Cancel</button>
                  <button className={btnPrimary} disabled={busy !== "" || editName.trim() === ""} onClick={() => void run(`edit-${pool.id}`, async () => {
                    await api.update(pool.id, { name: editName.trim(), description: editDescription });
                    setEditingId(null);
                  })}>Save</button>
                </div>
              </div>
              : <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold">{pool.name}</h3>
                    <span className="text-xs text-slate-400 dark:text-neutral-500">
                      {pool.projectCount} project{pool.projectCount === 1 ? "" : "s"}, {pool.managerCount} manager{pool.managerCount === 1 ? "" : "s"} ({pool.onlineManagerCount} online)
                    </span>
                    {!pool.hasEnrollmentToken && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">no enrollment token</span>}
                  </div>
                  {pool.description !== "" && <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">{pool.description}</p>}
                </div>
                {canWrite && <div className="flex flex-wrap gap-1.5">
                  <button className={btnSecondary} disabled={busy !== ""} onClick={() => void run(`token-${pool.id}`, async () => {
                    const rotated = await api.rotateEnrollmentToken(pool.id);
                    setIssued({ label: pool.name, token: rotated.enrollmentToken });
                  })}><RefreshIcon aria-hidden="true" className="size-4" />{pool.hasEnrollmentToken ? "New token" : "Generate token"}</button>
                  <button className={btnSecondary} disabled={busy !== ""} onClick={() => startEdit(pool)}>Edit</button>
                  <button className={btnDanger} disabled={busy !== "" || pool.projectCount > 0 || pool.managerCount > 0}
                    title={pool.projectCount > 0 ? "Reassign projects before deleting this pool."
                      : pool.managerCount > 0 ? "Revoke/remove its managers before deleting this pool." : "Delete pool"}
                    onClick={() => { if (window.confirm(`Delete Agent Pool “${pool.name}”?`)) void run(`delete-${pool.id}`, () => api.remove(pool.id)); }}>
                    <TrashIcon aria-hidden="true" className="size-4" />Delete</button>
                </div>}
              </div>}
          </li>)}
        </ul>}
    </section>}

    {!managers.data && !managers.error && <section className={card}><Loading label="Loading Agent Managers…" /></section>}
    {managers.data !== undefined && <section className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">Agent Managers</h2>
        <span className="text-xs text-slate-400 dark:text-neutral-500">{managers.data.items.length}</span>
      </div>
      <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">
        Each VM runs one outbound Agent Manager that enrolls into a pool and manages prewarmed one-job runner containers.
      </p>
      {managers.data.items.length === 0
        ? <p className="mt-3 text-sm text-slate-400 dark:text-neutral-500">
          No managers registered yet. Generate a pool enrollment token, then start an Agent Manager with <code className="font-mono">AGENT_ENROLLMENT_TOKEN</code>.
        </p>
        : <ul className="mt-4 space-y-3">
          {managers.data.items.map(manager => <li key={manager.id}
            className="rounded-lg border border-slate-200 p-3.5 dark:border-neutral-800">
            <div className="flex flex-wrap items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold">{manager.name}</h3>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${managerStatusStyle[manager.status]}`}>{manager.status}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">{manager.poolName ?? manager.poolId}</span>
                  {manager.revokedAt !== null && <span className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700 dark:bg-red-500/10 dark:text-red-400">revoked</span>}
                  {manager.version !== null && <span className="text-[11px] text-slate-400 dark:text-neutral-500">v{manager.version}</span>}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400">
                  {manager.status === "offline"
                    ? <>Offline — no live runners reporting{manager.lastSeenAt !== null && `, last seen ${formatRelative(manager.lastSeenAt)}`}</>
                    : <>
                      {manager.busyRunners} busy, {manager.readyRunners} ready, {manager.startingRunners} starting / {manager.maxRunners} max (min idle {manager.minIdleRunners})
                      {manager.lastSeenAt !== null && `, last seen ${formatRelative(manager.lastSeenAt)}`}
                    </>}
                </p>
                <p className="mt-1 break-all text-xs text-slate-500 dark:text-neutral-400">
                  Image: <span className="font-mono">{manager.runnerImage ?? "—"}</span>
                  {manager.runnerImageDigest !== null && <span className="font-mono"> ({manager.runnerImageDigest.slice(0, 20)}…)</span>}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {manager.capabilities.map(capability => <span key={capability}
                    className="rounded border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:border-neutral-700 dark:text-neutral-400">{capability}</span>)}
                </div>
                {manager.lastSeenAt !== null && <p className="mt-1 text-[11px] text-slate-400 dark:text-neutral-500">
                  {[
                    typeof manager.resources.availableMemoryMb === "number" ? `~${manager.resources.availableMemoryMb} MiB free` : null,
                    typeof manager.resources.availableDiskGb === "number" ? `~${manager.resources.availableDiskGb} GiB disk` : null,
                    typeof manager.resources.cpus === "number" ? `${manager.resources.cpus} CPUs` : null,
                    (manager.activeRuns?.length ?? 0) > 0 ? `${manager.activeRuns!.length} active run${manager.activeRuns!.length === 1 ? "" : "s"}` : null,
                  ].filter(Boolean).join(", ")}
                </p>}
              </div>
              {canWrite && <div className="flex flex-wrap gap-1.5">
                {manager.revokedAt === null && <>
                  <button className={btnSecondary} disabled={busy !== ""} onClick={() => void run(`drain-${manager.id}`, () => api.drainManager(manager.id, manager.status !== "draining"))}>
                    {manager.status === "draining" ? "Resume" : "Drain"}</button>
                  <button className={btnDanger} disabled={busy !== ""}
                    onClick={() => { if (window.confirm(`Revoke manager “${manager.name}”? Its Runner API access stops immediately.`)) void run(`revoke-${manager.id}`, () => api.revokeManager(manager.id)); }}>
                    Revoke</button>
                </>}
                <button className={btnDanger} disabled={busy !== ""}
                  onClick={() => { if (window.confirm(`Delete manager “${manager.name}”? Revoke it first if it is still online.`)) void run(`remove-${manager.id}`, () => api.removeManager(manager.id)); }}>
                  <TrashIcon aria-hidden="true" className="size-4" />Delete</button>
              </div>}
            </div>
            {manager.status === "offline"
              ? <p className="mt-3 rounded-md border border-dashed border-slate-200 px-3 py-2 text-xs text-slate-500 dark:border-neutral-700 dark:text-neutral-400">
                  No live runners — this manager is offline. Its local runner status will reappear after the next heartbeat.
                </p>
              : manager.runners.length > 0
              ? <div className="mt-3 overflow-hidden rounded-md border border-slate-200 dark:border-neutral-800">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-2.5 py-1.5 dark:border-neutral-800 dark:bg-neutral-800/30">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-neutral-400">Local runners</span>
                  <span className="text-[11px] text-slate-400 dark:text-neutral-500">{manager.runners.length} runner{manager.runners.length === 1 ? "" : "s"}, one job per runner</span>
                </div>
                <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
                  {manager.runners.map(runner => <li key={runner.runnerId}
                    className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 text-xs">
                    <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold capitalize ${runnerStatusStyle[runner.status]}`}>
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />{runner.status}
                    </span>
                    <code title={runner.runnerId} className="font-mono text-slate-600 dark:text-neutral-300">
                      {runner.runnerId.length > 16 ? `${runner.runnerId.slice(0, 16)}…` : runner.runnerId}
                    </code>
                    {runner.status === "busy" && runner.runId !== null && <span className="text-slate-500 dark:text-neutral-400">
                      → run <code title={runner.runId} className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">{runner.runId.slice(0, 8)}</code>
                    </span>}
                    {runner.createdAt !== null && <span className="ml-auto text-[10px] text-slate-400 dark:text-neutral-500">
                      started {formatRelative(runner.createdAt)}
                    </span>}
                  </li>)}
                </ul>
              </div>
              : <p className="mt-3 text-[11px] text-slate-400 dark:text-neutral-500">
                No local runners reported yet — the next manager heartbeat will include them.
              </p>}
          </li>)}
        </ul>}
    </section>}
  </div>;
}

function UsersPanel({ client }: { client: FlowistryClient }) {  const users = useResource(() => client.listUsers(), [client]);
  if (users.error !== null) return <section className={card}><Alert variant="error">{users.error}</Alert></section>;
  if (users.data === undefined) return <section className={card}><Loading label="Loading users…" /></section>;
  const items = users.data.items;
  return <section className={`${card} overflow-x-auto`}>
    <h2 className="text-lg font-semibold">Users</h2>
    {items.length === 0
      ? <p className="mt-2 text-sm text-slate-400 dark:text-neutral-500">No users yet.</p>
      : <table className="mt-3 w-full min-w-[40rem] text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-neutral-700 dark:text-neutral-400">
            <th className="py-2 pr-4 font-semibold">Name</th>
            <th className="py-2 pr-4 font-semibold">Email</th>
            <th className="py-2 pr-4 font-semibold">Roles</th>
            <th className="py-2 pr-4 font-semibold">Status</th>
            <th className="py-2 font-semibold">Joined</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-neutral-800">
          {items.map(u => <UserRow key={u.id} user={u} />)}
        </tbody>
      </table>}
  </section>;
}

function UserRow({ user }: { user: User }) {
  return <tr>
    <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-neutral-100">{user.name}</td>
    <td className="py-2.5 pr-4 text-slate-600 dark:text-neutral-300">{user.email}</td>
    <td className="py-2.5 pr-4">
      <div className="flex flex-wrap gap-1">
        {user.roles.length === 0
          ? <span className="text-xs text-slate-400 dark:text-neutral-500">none</span>
          : user.roles.map(r => <span key={r}
            className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">{r}</span>)}
      </div>
    </td>
    <td className="py-2.5 pr-4">
      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        user.status === "active"
          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400"
          : "bg-slate-100 text-slate-500 dark:bg-neutral-800 dark:text-neutral-400"}`}>{user.status}</span>
    </td>
    <td className="py-2.5 text-slate-500 dark:text-neutral-400">{new Date(user.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</td>
  </tr>;
}

function RolesPanel({ client }: { client: FlowistryClient }) {
  const roles = useResource(() => client.listRoles(), [client]);
  if (roles.error !== null) return <section className={card}><Alert variant="error">{roles.error}</Alert></section>;
  if (roles.data === undefined) return <section className={card}><Loading label="Loading roles…" /></section>;
  return <div className="grid gap-4 lg:grid-cols-2">
    {roles.data.map(role => <RoleCard key={role.id} role={role} />)}
  </div>;
}

function RoleCard({ role }: { role: Role }) {
  return <section className={card}>
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="text-lg font-semibold text-slate-900 dark:text-neutral-100">{role.name}</h2>
      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">{role.slug}</span>
      {role.system && <span className="rounded-full border border-indigo-200 px-2 py-0.5 text-[11px] font-medium text-indigo-600 dark:border-indigo-400/25 dark:text-indigo-400">built-in</span>}
    </div>
    {role.description !== null && <p className="mt-1.5 text-sm text-slate-500 dark:text-neutral-400">{role.description}</p>}
    <div className="mt-3 flex flex-wrap gap-1">
      {role.permissions.map(p => <span key={p}
        className="rounded border border-slate-200 px-1.5 py-0.5 font-mono text-[11px] text-slate-500 dark:border-neutral-700 dark:text-neutral-400">{p}</span>)}
    </div>
  </section>;
}

function AboutPanel() {
  return <section className={`${card} max-w-2xl`}>
    <h2 className="text-lg font-semibold">About Flowistry</h2>
    <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-neutral-300">
      Flowistry is a factory that produces software with AI agents. Work enters as tickets, flows
      through configurable visual pipelines, and every step is recorded in an append-only event log.
    </p>
    <dl className="mt-4 space-y-2 text-sm">
      {[
        ["Version", "0.1.0 — pipelines, runs and the board are live; agents plug in next."],
        ["Server", "Fastify REST API + PostgreSQL (single source of truth)."],
        ["Runtime", "Deterministic pipeline worker; queue lives in the database."],
        ["Web", "React SPA on the shared Flowistry UI kit."],
      ].map(([k, v]) => <div key={k} className="flex gap-4">
        <dt className="w-24 shrink-0 text-slate-500 dark:text-neutral-400">{k}</dt>
        <dd className="text-slate-700 dark:text-neutral-200">{v}</dd>
      </div>)}
    </dl>
  </section>;
}
