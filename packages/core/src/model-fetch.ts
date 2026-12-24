import { Agent, fetch } from "undici";
import { MAX_LLM_TIMEOUT_SECONDS, type ModelFetch } from "./settings.js";

// Give the server's model timeout room to fire and report an error before the transport closes.
const responseTimeoutMs = (MAX_LLM_TIMEOUT_SECONDS + 60) * 1_000;
const dispatcher = new Agent({ headersTimeout: responseTimeoutMs, bodyTimeout: responseTimeoutMs });

/** Node-only transport for model calls, so ordinary requests keep their default timeouts. */
export const modelFetch: ModelFetch = (url, options) => fetch(url, { ...options, dispatcher });
