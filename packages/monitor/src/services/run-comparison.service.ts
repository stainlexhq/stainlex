import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IRunComparison } from '../interfaces/i-run-comparison.js';
import type { IRunCompletionScope } from '../interfaces/i-run-completion-scope.js';
import type { IRunReportInput } from '../interfaces/i-run-report-input.js';
import { CheckTransitionService } from './check-transition.service.js';
import { OutageLogService } from './outage-log.service.js';
import { ScheduleService } from './schedule.service.js';

/**
 * Compares a run's results with the state the previous run left (F48, design §5 step 6), the same way for a run that
 * is over and for one that writes what it has so far (F50, appendix 2 §G).
 */
export class RunComparisonService {
  private readonly transitions = new CheckTransitionService();

  private readonly schedules = new ScheduleService();

  private readonly outageLog = new OutageLogService();

  /**
   * Compares the results given.
   *
   * @param input - the run's redacted input: every check's result, or those of the checks that have ended.
   * @param scope - the request, the selected checks and the previous state.
   * @returns the transitions, the intervals they were judged by and the input with the transitions applied.
   */
  compareWithPrevious(input: IRunReportInput, scope: IRunCompletionScope): IRunComparison {
    const now = input.startedAt;
    const intervals = this.schedules.resolveIntervals(scope.selected, scope.previous, now);
    const transitions = this.transitions.computeTransitions({
      previous: scope.previous,
      results: input.results,
      now,
      runnerIntervalMs: scope.request.runnerIntervalMs,
      intervals,
    });
    return {
      input: { ...input, results: this.applyTransitions(input.results, transitions) },
      transitions,
      intervals,
    };
  }

  /**
   * The state the run leaves: every result folded in, and each check's outages (F50, appendix 2 §G).
   *
   * @param comparison - what {@link compareWithPrevious} gave for the results.
   * @param scope - the request and the previous state.
   * @returns the next state, before the alerts' incidents and claims are folded in.
   */
  buildNextState(
    { input, transitions, intervals }: IRunComparison,
    { previous, request }: IRunCompletionScope,
  ): IMonitorState {
    const { results, startedAt: now } = input;
    return this.outageLog.recordOutages(
      this.transitions.toNextState(previous, results, now, intervals),
      { previous, results, now, runnerIntervalMs: request.runnerIntervalMs, intervals },
      transitions,
    );
  }

  /** Sets each result's `recovered` and `missedRuns` from its transition, their one owner (appendix 2 §K.4). */
  private applyTransitions(
    results: readonly IMonitorCheckResult[],
    transitions: readonly ICheckTransition[],
  ): IMonitorCheckResult[] {
    return results.map((result) => {
      const transition = transitions.find(({ checkName }) => checkName === result.name);
      return {
        ...result,
        recovered: transition?.isRecovered ?? false,
        missedRuns: transition?.missedRuns ?? 0,
      };
    });
  }
}
