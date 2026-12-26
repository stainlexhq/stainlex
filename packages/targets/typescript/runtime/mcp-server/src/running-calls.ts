/** What tells one call from every other: who made it, in which session, and the id it has there. */
export interface CallKey {
  /** Who calls. Without it, a caller could cancel the calls of another. */
  caller: string;
  sessionId: string;
  requestId: unknown;
}

/**
 * The calls this process is answering, so that a client can cancel one. Its message that says so is an HTTP request of
 * its own, which reaches another MCP server object than the call did.
 */
export class RunningCalls {
  private readonly calls = new Map<string, () => void>();

  /**
   * Adds a call.
   *
   * @param cancel stops it.
   * @returns takes it out again, once it has ended.
   */
  add(key: CallKey, cancel: () => void): () => void {
    const text = toText(key);
    this.calls.set(text, cancel);
    return () => {
      // A client may have used the id again since.
      if (this.calls.get(text) === cancel) {
        this.calls.delete(text);
      }
    };
  }

  /** Stops a call. Nothing happens when there is none: it may have ended, or run in another copy of this process. */
  cancel(key: CallKey): void {
    this.calls.get(toText(key))?.();
  }
}

function toText({ caller, sessionId, requestId }: CallKey): string {
  return JSON.stringify([caller, sessionId, requestId]);
}
