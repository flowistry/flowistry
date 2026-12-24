import { randomUUID } from "node:crypto";
import type { RunnerEvent, RunnerEventType } from "@flowistry/core";
import { JobApiError, type JobClient } from "./job-client.js";

const BATCH_SIZE = 100;
const MAX_BACKOFF_MS = 5_000;

const wait = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Ordered, at-least-once event reporter. Sequence numbers are assigned synchronously, batches are
 * delivered strictly in order, and retryable transport errors back off without dropping events.
 * A stale lease (401/403/410) stops reporting rather than looping forever.
 */
export class EventReporter {
  private nextSeq = 1;
  private queue: RunnerEvent[] = [];
  private draining: Promise<void> | null = null;
  private fatalError: Error | null = null;

  constructor(
    private readonly client: JobClient,
    private readonly runId: string,
    private readonly onFatal?: (err: Error) => void,
  ) {}

  get fatal(): Error | null { return this.fatalError; }

  emit(type: RunnerEventType, payload: Record<string, unknown>): RunnerEvent {
    const event: RunnerEvent = {
      eventId: randomUUID(),
      runId: this.runId,
      seq: this.nextSeq++,
      type,
      at: new Date().toISOString(),
      payload,
    };
    this.queue.push(event);
    this.schedule();
    return event;
  }

  private schedule(): void {
    if (this.draining !== null || this.fatalError !== null) return;
    this.draining = this.drain().finally(() => {
      this.draining = null;
      if (this.queue.length > 0 && this.fatalError === null) this.schedule();
    });
  }

  private async drain(): Promise<void> {
    let backoff = 250;
    while (this.queue.length > 0 && this.fatalError === null) {
      const batch = this.queue.slice(0, BATCH_SIZE);
      try {
        await this.client.postEvents(batch);
        this.queue.splice(0, batch.length);
        backoff = 250;
      } catch (err) {
        if (err instanceof JobApiError && err.status >= 400 && err.status < 500) {
          if (err.status === 401 || err.status === 403 || err.status === 410) {
            this.fatalError = err;
            this.onFatal?.(err);
            return;
          }
          // Other 4xx: drop the rejected batch so one malformed event cannot wedge the stream.
          console.error(`Event batch rejected (${err.status}): ${err.message}`);
          this.queue.splice(0, batch.length);
          continue;
        }
        await wait(backoff);
        backoff = Math.min(MAX_BACKOFF_MS, backoff * 2);
      }
    }
  }

  async flush(): Promise<void> {
    while (this.queue.length > 0 || this.draining !== null) {
      if (this.fatalError !== null) return;
      this.schedule();
      await Promise.race([this.draining ?? Promise.resolve(), wait(500)]);
      if (this.queue.length > 0 && this.draining === null) await wait(50);
    }
  }
}
