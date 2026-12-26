import { addTokenUsage, type LlmCallOptions } from "@flowistry/core";
import { structuredOutput } from "./structured-output.js";
import type { NodeContext, Ports } from "./types.js";

export async function llm({ node, inputs, llm: call, trace }: NodeContext): Promise<Ports> {
  const structured = structuredOutput(node);
  const options: LlmCallOptions = {
    providerId: node.providerId, model: node.model, temperature: node.temperature, reasoningEffort: node.reasoningEffort,
    timeoutMs: node.timeoutSeconds === undefined ? undefined : node.timeoutSeconds * 1000,
    systemPrompt: structured
      ? [inputs.systemPrompt?.trim(), structured.instructions].filter(Boolean).join("\n\n")
      : inputs.systemPrompt,
    ...(structured !== undefined ? { responseFormat: structured.responseFormat } : {}),
  };
  async function complete(prompt: string): Promise<string> {
    const reply = await call.complete(prompt, { ...options, llmNodeId: node.id });
    if (typeof reply === "string") return reply;
    if (reply.usage) trace.usage = addTokenUsage(trace.usage, reply.usage);
    return reply.text;
  }
  const raw = await complete(inputs.prompt!);
  if (!structured) return { text: raw.trim() };
  return structured.validate(raw, (previous, feedback) => complete([
    inputs.prompt, "", "# Retry structured output", "Previous reply:", previous.slice(0, 8_000), feedback,
  ].join("\n")));
}
