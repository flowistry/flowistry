import { useState } from "react";
import type { FormEvent } from "react";
import type { FlowistryClient } from "@flowistry/core";
import type { AuthContext } from "@flowistry/core";
import { LogoIcon } from "./icons.js";
import { apiErrorMessage, btnPrimary, inputCls } from "./ui.js";
import Alert from "./Alert.js";

interface Props {
  client: FlowistryClient;
  onSuccess: (ctx: AuthContext) => void;
}

export default function LoginForm({ client, onSuccess }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSuccess(await client.login({ email, password }));
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 dark:bg-neutral-950 font-sans">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-8 shadow-sm"
      >
        <h1 className="flex items-center gap-2.5 text-xl font-semibold text-slate-900 dark:text-neutral-100">
          <LogoIcon className="h-8 w-8" />
          Flowistry
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-neutral-400">Sign in to the sync server</p>

        <label className="mt-6 block text-sm font-medium text-slate-700 dark:text-neutral-300">
          Email
          <input
            type="email"
            required
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="username"
            className={`${inputCls} mt-1`}
          />
        </label>

        <label className="mt-4 block text-sm font-medium text-slate-700 dark:text-neutral-300">
          Password
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            className={`${inputCls} mt-1`}
          />
        </label>

        {error !== null && <Alert variant="error" className="mt-5">{error}</Alert>}

        <button
          type="submit"
          disabled={busy}
          className={`${btnPrimary} mt-6 w-full justify-center`}
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
