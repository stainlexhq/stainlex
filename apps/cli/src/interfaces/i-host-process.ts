/**
 * The process the CLI runs in, as far as interrupts and crashes are concerned: the Node process in
 * production, a stand-in in specs.
 */
export interface IHostProcess {
  /**
   * Calls `listener` every time the signal arrives.
   *
   * @param signal - for example `SIGINT`.
   * @param listener - what to do.
   */
  on(signal: NodeJS.Signals, listener: () => void): void;
  /**
   * Calls `listener` with each fault nothing caught, instead of Node's own crash report and exit.
   *
   * @param event - which kind of fault.
   * @param listener - what to do with the fault.
   */
  on(event: 'uncaughtException' | 'unhandledRejection', listener: (error: unknown) => void): void;
  /**
   * Removes a listener added with {@link on}.
   *
   * @param signal - the signal it listens for.
   * @param listener - the listener.
   */
  off(signal: NodeJS.Signals, listener: () => void): void;
  /**
   * Removes a fault listener added with {@link on}.
   *
   * @param event - the kind of fault it listens for.
   * @param listener - the listener.
   */
  off(event: 'uncaughtException' | 'unhandledRejection', listener: (error: unknown) => void): void;
  /**
   * Ends the process at once with an exit code.
   *
   * @param code - the exit code.
   */
  exit(code: number): void;
}
