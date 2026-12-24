/** Cooperative cancellation shared by the job controller, command executor and LLM client. */
export class Cancellation {
  private cancelled = false;
  private cancelReason = "";
  private readonly listeners = new Set<() => void>();
  private abortController = new AbortController();

  get isCancelled(): boolean { return this.cancelled; }
  get reason(): string { return this.cancelReason; }
  get signal(): AbortSignal { return this.abortController.signal; }

  cancel(reason: string): void {
    if (this.cancelled) return;
    this.cancelled = true;
    this.cancelReason = reason;
    this.abortController.abort(new Error(reason));
    for (const listener of [...this.listeners]) {
      try { listener(); } catch { /* cancellation listeners are best-effort */ }
    }
    this.listeners.clear();
  }

  onCancel(listener: () => void): () => void {
    if (this.cancelled) { listener(); return () => undefined; }
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  throwIfCancelled(): void {
    if (this.cancelled) throw new Error(this.cancelReason || "Run cancelled.");
  }
}

export class CancelledError extends Error {
  constructor(message = "Run cancelled.") {
    super(message);
    this.name = "CancelledError";
  }
}
