import type { IChildProcessOutcome } from '../interfaces/i-child-process-outcome.js';
import type { IChildProcessRequest } from '../interfaces/i-child-process-request.js';

/**
 * Runs one child process to completion, within a time limit, and reports how it ended.
 *
 * @remarks
 * The port a package that sits below the composition root (such as `@stainlex/repo`, which runs
 * git) uses to start a process, so it never spawns one itself. The composition root binds it to
 * core's `ChildProcessService`, the one spawn path, so `stopAll` and `killAllNow` reach every child
 * (G47-I6).
 */
export interface IProcessRunner {
  /**
   * Whether the run that is asking may not use the network (`--offline`, and every command that promises none), so
   * a package that starts a tool can turn off what the environment alone does not. Absent when never offline.
   */
  readonly isOffline?: boolean;
  /**
   * Runs one child process.
   *
   * @param request - the executable, its arguments, directory, environment, time limit and output
   *   cap.
   * @returns how it ended and the tail of what it printed. It never rejects: a child that cannot
   *   start resolves with `spawnError` set.
   */
  run(request: IChildProcessRequest): Promise<IChildProcessOutcome>;
}
