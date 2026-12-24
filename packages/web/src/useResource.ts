import { useCallback, useEffect, useState } from "react";
import { apiErrorMessage } from "./components/ui.js";

interface Resource<T> {
  data: T | undefined;
  error: string | null;
  reload: () => void;
  setData: (data: T) => void;
}

/** Tiny fetch-on-mount hook: loads, exposes errors, and can be re-run. */
export function useResource<T>(load: () => Promise<T>, deps: readonly unknown[]): Resource<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    load().then(
      (value) => {
        if (!cancelled) {
          setData(value);
          setError(null);
        }
      },
      (err: unknown) => {
        if (!cancelled) setError(apiErrorMessage(err));
      },
    );
    return () => {
      cancelled = true;
    };
    // deps is the caller's dependency list, refreshed by nonce on reload.
  }, [...deps, nonce]);

  return { data, error, reload, setData };
}
