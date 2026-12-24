import type { AuthContext } from "@flowistry/core";

/** The signed-in user's card: identity, roles, effective permissions. */
export default function UserPanel({ ctx }: { ctx: AuthContext }) {
  const { user, permissions } = ctx;
  return (
    <section className="rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-6 shadow-sm">
      <div className="flex items-baseline gap-3">
        <h2 className="text-lg font-medium text-slate-900 dark:text-neutral-100">{user.name}</h2>
        <span
          className={`rounded-full px-2 py-0.5 text-xs ${
            user.status === "active" ? "bg-green-50 dark:bg-green-500/10 text-green-700 dark:text-green-400" : "bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400"
          }`}
        >
          {user.status}
        </span>
      </div>
      <p className="mt-0.5 font-mono text-sm text-slate-500 dark:text-neutral-400">{user.email}</p>

      <h3 className="mt-6 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-neutral-500">Roles</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {user.roles.length === 0 ? (
          <span className="text-sm text-slate-400 dark:text-neutral-500">none</span>
        ) : (
          user.roles.map((r) => (
            <span key={r} className="rounded-full border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/15 px-2.5 py-0.5 font-mono text-xs text-indigo-700 dark:text-indigo-300">
              {r}
            </span>
          ))
        )}
      </div>

      <h3 className="mt-6 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-neutral-500">
        Effective permissions
      </h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {permissions.map((p) => (
          <span key={p} className="rounded-full border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800/60 px-2.5 py-0.5 font-mono text-xs text-slate-600 dark:text-neutral-300">
            {p}
          </span>
        ))}
      </div>
    </section>
  );
}
