import { Agent, fetch } from "undici";
import { MAX_LLM_TIMEOUT_SECONDS, type ModelFetch } from "./settings.js";

// Give the server's model timeout room to fire and report an error before the transport closes.
const responseTimeoutMs = (MAX_LLM_TIMEOUT_SECONDS + 60) * 1_000;
const dispatcher = new Agent({ headersTimeout: responseTimeoutMs, bodyTimeout: responseTimeoutMs });

/** Node-only transport for model calls, so ordinary requests keep their default timeouts. */
export const modelFetch: ModelFetch = (url, options) => fetch(url, { ...options, dispatcher });

/** Observe the headers added by fetch (including content-length) without changing the shared pool. */
export function withModelHeaders(observe: (headers: Record<string, string>) => void): ModelFetch {
  const traced = dispatcher.compose(dispatch => (request, handler) => {
    // Undici fetch supplies its headers as a record, unlike low-level dispatch's other input forms.
    if (request.headers && !Array.isArray(request.headers)) {
      observe(Object.fromEntries(Object.entries(request.headers).map(([key, value]) => [key, String(value)])));
    }
    return dispatch(request, handler);
  });
  return (url, options) => fetch(url, { ...options, dispatcher: traced });
}
