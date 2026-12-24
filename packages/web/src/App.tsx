import { useEffect, useState } from "react";
import { FlowistryClient, type AuthContext } from "@flowistry/core";
import LoginForm from "./components/LoginForm";
import Workspace from "./Workspace";
import { LogoIcon } from "./components/icons";
import { usePath } from "./router";
import { apiFetch } from "./apiFetch";

const client = new FlowistryClient({ baseUrl: "/api", credentials: "include", fetchImpl: apiFetch });

type ViewState =
  | { kind: "loading" }
  | { kind: "anon" }
  | { kind: "authed"; ctx: AuthContext };

export default function App() {
  const path = usePath();
  const [view, setView] = useState<ViewState>({ kind: "loading" });

  // Restore the session on load (cookie is httpOnly, so just ask the server).
  useEffect(() => {
    client
      .me()
      .then((ctx) => setView({ kind: "authed", ctx }))
      .catch(() => setView({ kind: "anon" }));
  }, []);

  const logout = async () => {
    try {
      await client.logout();
    } catch {
      /* session already gone */
    }
    setView({ kind: "anon" });
  };

  if (view.kind === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-900 dark:bg-neutral-950 font-sans">
        <span className="flex items-center gap-3 text-sm text-slate-400 dark:text-neutral-500">
          <LogoIcon className="h-8 w-8 text-slate-100" />
          Flowistry
        </span>
      </main>
    );
  }
  if (view.kind === "anon") {
    return <LoginForm client={client} onSuccess={(ctx) => setView({ kind: "authed", ctx })} />;
  }
  return <Workspace client={client} ctx={view.ctx} path={path} onLogout={logout} />;
}
