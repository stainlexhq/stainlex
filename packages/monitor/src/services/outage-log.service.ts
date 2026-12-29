import { outagesKept } from '../constants/outage-log.constant.js';
import { AssertionSource } from '../enums/assertion-source.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IMonitorAssertionResult } from '../interfaces/i-monitor-assertion-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IOutageRecord } from '../interfaces/i-outage-record.js';
import type { ITransitionInput } from '../interfaces/i-transition-input.js';

/**
 * Keeps each check's outages in the state, so an outage's start survives its end (F50, appendix 2 §G), and holds the
 * one rule for a slow run (ruling X-9).
 *
 * @remarks
 * Pure: the log is a function of the previous state, the run's results and its transitions. Only a failed run opens
 * or lengthens an outage. A skipped run says nothing about the service (appendix 2 §G), though
 * `CheckTransitionService` counts it as failing, so an outage that follows skipped runs opens at its first failed run
 * and not at the transition.
 */
export class OutageLogService {
  /**
   * Folds one run into the outages.
   *
   * @param next - the next state, from `CheckTransitionService.toNextState`.
   * @param input - what the transitions were computed from; its previous state holds the log so far.
   * @param transitions - the run's transitions, from `CheckTransitionService.computeTransitions`; never a channel's
   *   alert scope, whose start under a quorum is another one.
   * @returns the next state with each check's outages, the newest {@link outagesKept} over all checks. One that still
   *   lasts is dropped only after every ended one, as its start would be lost.
   */
  recordOutages(
    next: IMonitorState,
    input: ITransitionInput,
    transitions: readonly ICheckTransition[],
  ): IMonitorState {
    const previousByName = new Map(input.previous.checks.map((check) => [check.name, check]));
    const resultByName = new Map(input.results.map((result) => [result.name, result]));
    const transitionByName = new Map(transitions.map((each) => [each.checkName, each]));
    const outagesByName = new Map(
      next.checks.map(({ name }) => {
        const previous = previousByName.get(name);
        const result = resultByName.get(name);
        const outages =
          result === undefined
            ? (previous?.outages ?? [])
            : this.foldRun(result, previous, transitionByName.get(name), input.now);
        return [name, outages];
      }),
    );
    const kept = this.selectKept([...outagesByName.values()].flat());
    const checks = next.checks.map(({ outages: _replaced, ...check }) => {
      const outages = (outagesByName.get(check.name) ?? []).filter((outage) => kept.has(outage));
      return outages.length === 0 ? check : { ...check, outages };
    });
    return { schemaVersion: 1, checks };
  }

  /**
   * Whether a run was slow: it failed, and only response-time assertions failed (F50, ruling X-9).
   *
   * @param result - how the check ended.
   * @returns `true` when every step that failed did so by response-time assertions alone; `false` for a run that
   *   passed or was skipped, got no answer, or failed anything else, a script's own assertion included.
   */
  isSlowRun(result: IMonitorCheckResult): boolean {
    const failedSteps = result.steps.filter(({ status }) => status === MonitorStepStatus.failed);
    return (
      result.status === MonitorCheckStatus.failed &&
      failedSteps.length > 0 &&
      failedSteps.every(({ failure, assertions }) => {
        const failed = assertions.filter(({ status }) => status === MonitorStepStatus.failed);
        return (
          failure === null &&
          failed.length > 0 &&
          failed.every((assertion) => this.isResponseTime(assertion))
        );
      })
    );
  }

  /** Whether the result is a `responseTime` assertion's, by the description `AssertionEvaluatorService` gives it. */
  private isResponseTime({ description, expected }: IMonitorAssertionResult): boolean {
    return description === `${AssertionSource.responseTime} ${expected}`;
  }

  /** One check's outages after its run: the one under way ended or lengthened, a new one opened, or all as they were. */
  private foldRun(
    result: IMonitorCheckResult,
    previous: IMonitorCheckState | undefined,
    transition: ICheckTransition | undefined,
    now: Date,
  ): IOutageRecord[] {
    const outages = previous?.outages ?? [];
    const open = outages.find(({ endedAt }) => endedAt === null);
    if (open !== undefined) {
      const ended = outages.filter(({ endedAt }) => endedAt !== null);
      return [...ended, this.continueOutage(open, result, now)];
    }
    return result.status === MonitorCheckStatus.failed
      ? [...outages, this.openOutage(result, previous, transition, now)]
      : outages;
  }

  /**
   * The outage under way after one more run: ended by a pass, which is no recovery to tell when a run died before it
   * told the failure; lengthened by a failure; otherwise as it was.
   */
  private continueOutage(
    open: IOutageRecord,
    result: IMonitorCheckResult,
    now: Date,
  ): IOutageRecord {
    if (result.status === MonitorCheckStatus.passed) {
      return { ...open, endedAt: now.toISOString() };
    }
    if (result.status !== MonitorCheckStatus.failed) {
      return open;
    }
    return {
      ...open,
      failedRuns: open.failedRuns + 1,
      isSlowOnly: open.isSlowOnly && this.isSlowRun(result),
    };
  }

  /**
   * A new outage: from the transition's start, or from this run when skipped runs came before it. A check that already
   * failed in the previous run with no outage in the log (a state from before M22) keeps the start and the count the
   * state holds, and is not called slow, as its earlier runs are unknown.
   */
  private openOutage(
    result: IMonitorCheckResult,
    previous: IMonitorCheckState | undefined,
    transition: ICheckTransition | undefined,
    now: Date,
  ): IOutageRecord {
    if (previous?.lastStatus === MonitorCheckStatus.failed) {
      return {
        startedAt: previous.failingSince ?? now.toISOString(),
        endedAt: null,
        failedRuns: previous.consecutiveFailures + 1,
        isSlowOnly: false,
      };
    }
    return {
      startedAt: (transition?.failingSince ?? now).toISOString(),
      endedAt: null,
      failedRuns: 1,
      isSlowOnly: this.isSlowRun(result),
    };
  }

  /** The outages that stay: those that last first, then the newest by start. */
  private selectKept(outages: readonly IOutageRecord[]): ReadonlySet<IOutageRecord> {
    const newestFirst = outages.toSorted((left, right) => {
      if ((left.endedAt === null) !== (right.endedAt === null)) {
        return left.endedAt === null ? -1 : 1;
      }
      if (left.startedAt === right.startedAt) {
        return 0;
      }
      return left.startedAt > right.startedAt ? -1 : 1;
    });
    return new Set(newestFirst.slice(0, outagesKept));
  }
}
