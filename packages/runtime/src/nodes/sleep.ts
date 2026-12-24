import { SLEEP_MAX_SECONDS } from "@flowistry/core";
import type { NodeContext, Ports } from "./types.js";

function cancelled(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new Error("Run cancelled.");
}

/** Parses, validates, then waits for the requested seconds; cancellation wakes it immediately. */
export async function sleep({ inputs, data }: NodeContext): Promise<Ports> {
  const raw = (inputs.seconds ?? "").trim();
  if (raw === "") throw new Error("Sleep needs a duration in seconds.");
  const seconds = Number(raw);
  if (!Number.isFinite(seconds)) throw new Error(`Sleep duration “${raw}” is not a valid number of seconds.`);
  if (seconds < 0) throw new Error("Sleep duration cannot be negative.");
  if (seconds > SLEEP_MAX_SECONDS)
    throw new Error(`Sleep duration ${raw} seconds exceeds the maximum of ${SLEEP_MAX_SECONDS} seconds (1 hour).`);
  if (seconds === 0) return {};
  const signal = data.signal;
  if (signal?.aborted) throw cancelled(signal);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, Math.round(seconds * 1000));
    function onAbort() {
      clearTimeout(timer);
      reject(cancelled(signal!));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) onAbort();
  });
  return {};
}
