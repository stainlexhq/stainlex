import type { ICheckExecution } from '../interfaces/i-check-execution.js';
import type { ICheckRunPlan } from '../interfaces/i-check-run-plan.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { CheckRunService } from './check-run.service.js';

/**
 * Runs the checks in their start order, at most `concurrency` at once; an aborted signal ends the steps in flight.
 *
 * @param checkRunner - runs each check, or gives it as not run once the run's deadline has passed.
 * @param plan - each check with its context, the order they start in and how many run at once.
 * @param signal - the run's.
 * @returns one execution per check, in the order of the plan's contexts, whatever order they started or ended in.
 */
export async function runChecks(
  checkRunner: CheckRunService,
  { contexts, startOrder, concurrency }: ICheckRunPlan,
  signal: AbortSignal,
): Promise<ICheckExecution[]> {
  const executions = new Map<ILoadedCheck, ICheckExecution>();
  const queue = startOrder.values();
  const runQueued = async (): Promise<void> => {
    for (const check of queue) {
      const context = contexts.get(check);
      if (context !== undefined) {
        executions.set(check, await checkRunner.runCheck(check, context, signal));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, contexts.size) }, runQueued));
  return [...contexts.keys()].flatMap((check) => executions.get(check) ?? []);
}
