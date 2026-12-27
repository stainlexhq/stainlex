/**
 * What one tool call brings besides its input: how it is cancelled, and how it hears that it is alive (M11 design v2,
 * D217).
 */
export interface IMcpCallContext {
  /** Aborted when the client cancels this call, or the connection closes. */
  readonly cancelSignal: AbortSignal;
  /**
   * Sends one progress notification, `null` when the client asked for none. It never throws.
   *
   * @param count - how many this call has sent, this one included; it must grow with each.
   * @param message - whether the call is `running` or `queued`.
   */
  readonly progress: ((count: number, message: string) => void) | null;
}
