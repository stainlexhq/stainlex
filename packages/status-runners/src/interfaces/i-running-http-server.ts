/** A server that listens (F50, design part 1 §3). */
export interface IRunningHttpServer {
  /** The port it listens on. */
  readonly port: number;
  /**
   * Takes no more requests, and lets the ones in flight finish within a few seconds.
   *
   * @returns once every connection is closed and the work left for after the answers is done.
   */
  close(): Promise<void>;
}
