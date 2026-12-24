import { z } from "zod";

const count = z.number().int().nonnegative().nullable();

/** Input includes cached reads. Null means the provider did not report that counter. */
export const tokenUsageSchema = z.object({
  inputTokens: count,
  outputTokens: count,
  cachedReadTokens: count,
  /** Some counters include only a subset of the calls. */
  partial: z.literal(true).optional(),
});
export type TokenUsage = z.infer<typeof tokenUsageSchema>;

function tokens(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** Normalize OpenAI-compatible usage without mistaking a missing counter for zero. */
export function providerTokenUsage(usage: unknown): TokenUsage {
  const u = usage as {
    prompt_tokens?: unknown; completion_tokens?: unknown;
    input_tokens?: unknown; output_tokens?: unknown;
    prompt_tokens_details?: { cached_tokens?: unknown };
    input_tokens_details?: { cached_tokens?: unknown };
    prompt_cache_hit_tokens?: unknown; cached_tokens?: unknown;
    cache_read_input_tokens?: unknown; cache_creation_input_tokens?: unknown;
  } | null;
  const prompt = tokens(u?.prompt_tokens);
  const input = tokens(u?.input_tokens);
  const reads = tokens(u?.cache_read_input_tokens);
  const cached = tokens(u?.prompt_tokens_details?.cached_tokens) ?? tokens(u?.input_tokens_details?.cached_tokens)
    ?? tokens(u?.prompt_cache_hit_tokens) ?? reads ?? tokens(u?.cached_tokens);
  // Anthropic-style input_tokens excludes the separately billed cache reads and writes.
  const inputTokens = prompt ?? (input === null ? null
    : tokens(input + (reads ?? 0) + (tokens(u?.cache_creation_input_tokens) ?? 0)));
  return {
    inputTokens,
    outputTokens: tokens(u?.completion_tokens) ?? tokens(u?.output_tokens),
    cachedReadTokens: cached !== null && inputTokens !== null && cached > inputTokens ? null : cached,
  };
}

/** Keep known counts when providers differ in what they report. Never mutate an earlier trace. */
export function addTokenUsage(a: TokenUsage | undefined, b: TokenUsage): TokenUsage {
  if (a === undefined) return b;
  const total = { ...b };
  if (a.partial) total.partial = true;
  for (const key of ["inputTokens", "outputTokens", "cachedReadTokens"] as const) {
    const x = a[key], y = b[key];
    if (x === null && y === null) continue;
    total[key] = tokens((x ?? 0) + (y ?? 0));
    if (x === null || y === null || total[key] === null) total.partial = true;
  }
  return total;
}

export function runTokenUsage(results: readonly { usage?: TokenUsage }[]): TokenUsage | undefined {
  let total: TokenUsage | undefined;
  for (const step of results) {
    if (step.usage !== undefined) total = addTokenUsage(total, step.usage);
  }
  return total;
}
