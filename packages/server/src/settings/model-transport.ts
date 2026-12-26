import type { LlmProviderKind, ModelFetch } from "@flowistry/core";
import { modelFetch } from "@flowistry/core/model-fetch";

/** OpenCode Go identifies Flowistry and uses the same session through a node's tool turns and retries. */
export function providerModelFetch(kind: LlmProviderKind, conversationId: string, send: ModelFetch = modelFetch): ModelFetch {
  if (kind !== "opencode-go") return send;
  const session = "ses_" + conversationId.replaceAll("-", "");
  return (url, options) => send(url, {
    ...options,
    headers: { ...options.headers, "user-agent": "Flowistry", "x-opencode-session": session },
  });
}
