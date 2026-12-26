/** How a service that asks a remote again waits, and tells the log that it does (F38, M10 release review I4). */
export interface IRetryPacing {
  /**
   * Waits.
   *
   * @param milliseconds - how long.
   * @returns once the time has passed.
   */
  wait(milliseconds: number): Promise<void>;
  /**
   * Writes one line to the run's log.
   *
   * @param line - the line, without its line ending.
   */
  report(line: string): void;
}
