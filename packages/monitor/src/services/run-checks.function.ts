import type { ICheckExecution } from '../interfaces/i-check-execution.js';
import type { ICheckRunContext } from '../interfaces/i-check-run-context.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { CheckRunService } from './check-run.service.js';

/**
 * Runs the checks, at most `concurrency` at once; an aborted signal ends the steps in flight.
 *
 * @param checkRunner - runs each check, or gives it as not run once the run's deadline has passed.
 * @param contexts - each check with its context.
 * @param concurrency - a whole number from 1.
 * @param signal - the run's.
 * @returns one execution per check, in the order given.
 */
export async function runChecks(
  checkRunner: CheckRunService,
  contexts: ReadonlyMap<ILoadedCheck, ICheckRunContext>,
  concurrency: number,
  signal: AbortSignal,
): Promise<ICheckExecution[]> {
  const executions: ICheckExecution[] = [];
  const queue = [...contexts].entries();
  const runQueued = async (): Promise<void> => {
    for (const [index, [check, context]] of queue) {
      executions[index] = await checkRunner.runCheck(check, context, signal);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, contexts.size) }, runQueued));
  return executions;
}
