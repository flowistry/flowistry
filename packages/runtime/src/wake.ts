import { Client } from "pg";
import { setTimeout as sleep } from "node:timers/promises";

/**
 * Sleep-until-notified, with a deadline. `NOTIFY` is the fast path; the deadline is
 * the guarantee, because a notification lost across a reconnect must never stall the
 * queue — the next poll finds the work anyway. Built for a single waiter: the worker loop.
 */
export class Wakeup {
  private pending: (() => void) | undefined;
  private signaled = false;

  /** Wakes the current waiter, or is remembered for the next one. */
  signal(): void {
    const done = this.pending;
    if (done) {
      this.pending = undefined;
      done();
    } else {
      this.signaled = true;
    }
  }

  /** Resolves on the next signal, or on the deadline — whichever comes first. */
  wait(deadlineMs: number): Promise<"signal" | "timeout"> {
    if (this.signaled) {
      this.signaled = false;
      return Promise.resolve("signal");
    }
    return new Promise(resolve => {
      const timer = setTimeout(() => { this.pending = undefined; resolve("timeout"); }, deadlineMs);
      this.pending = () => { clearTimeout(timer); resolve("signal"); };
    });
  }
}

/**
 * Keeps one connection listening on `channel` and signals `wakeup` per notification.
 * Reconnects on failure, signalling once it is back so anything missed while down is
 * picked up immediately. `channel` must be a constant identifier: it cannot be a parameter.
 */
export function listen(channel: string, connectionString: string, wakeup: Wakeup): () => Promise<void> {
  const controller = new AbortController();
  const { signal } = controller;
  let releaseListener: (() => void) | undefined;
  const task = (async () => {
    while (!signal.aborted) {
      const client = new Client({ connectionString, connectionTimeoutMillis: 5_000, query_timeout: 5_000 });
      // Observe disconnects before setup: a socket can close while LISTEN is in flight.
      const disconnected = new Promise<void>(resolve => {
        client.once("end", resolve);
        client.on("error", err => {
          console.error(`Listener on ${channel} dropped:`, err.message);
          resolve();
        });
        releaseListener = resolve;
      });
      try {
        await client.connect();
        client.on("notification", () => wakeup.signal());
        await client.query(`LISTEN ${channel}`);
        console.log(`Listening on ${channel}.`);
        wakeup.signal(); // notifications sent while we were away are already in the table
        await disconnected;
      } catch (err) {
        console.error(`Listener on ${channel} unavailable:`, err instanceof Error ? err.message : err);
      }
      releaseListener = undefined;
      await client.end().catch(() => undefined);
      if (!signal.aborted) await sleep(2_000, undefined, { signal }).catch(() => undefined);
    }
  })();

  return async () => {
    controller.abort();
    releaseListener?.();
    await task;
  };
}
