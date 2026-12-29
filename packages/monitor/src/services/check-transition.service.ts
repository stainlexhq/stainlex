import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IScheduleInterval } from '../interfaces/i-schedule-interval.js';
import type { IToldCheckState } from '../interfaces/i-told-check-state.js';
import type { ITransitionInput } from '../interfaces/i-transition-input.js';
import type { IPagerDutyIncidentOutcome } from '../interfaces/i-pagerduty-incident-outcome.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { PagerDutyEventAction } from '../enums/pagerduty-event-action.enum.js';
import { PagerDutyEventStatus } from '../enums/pagerduty-event-status.enum.js';
import { missedRunGapFactor } from '../constants/monitor-defaults.constant.js';

/** What the channels know of a check no run has told them about. */
const neverToldState: IToldCheckState = {
  lastRunAt: null,
  consecutiveFailures: 0,
  failingSince: null,
};

/**
 * Compares a run with the state the previous one left, and builds the next state (F48, design §7 and §8.2).
 *
 * @remarks
 * Pure: the run's time arrives as `now`. A skipped check counts as failing, as it fails the run (design §5). A check the
 * run did not reach (`notRun`) has no transition and keeps its entry, so it is due again on the next run, and the runs
 * it missed are counted when it runs (F50, appendix 2 §G).
 * PagerDuty incidents (M17 design §5.6, G-11) are opt-in: a state no PagerDuty channel touched has no
 * `openIncidents`, and every other result is as before.
 */
export class CheckTransitionService {
  /**
   * Finds each check that started failing, recovered or missed runs: the one place that decides either change.
   *
   * @param input - the previous state, this run's results, its time, the runner's interval and each check's interval.
   * @returns one transition per such check, sorted by name; a check with no state entry has one only when it fails. A
   *   result's `overlapSkipped` fires are not counted again as missed runs.
   */
  computeTransitions(input: ITransitionInput): ICheckTransition[] {
    const previousByName = this.indexByName(input.previous.checks);
    return input.results
      .filter(({ status }) => status !== MonitorCheckStatus.notRun)
      .map((result) => this.transitionOf(result, previousByName.get(result.name), input))
      .filter(
        ({ isNewlyFailing, isRecovered, missedRuns }) =>
          isNewlyFailing || isRecovered || missedRuns > 0,
      )
      .sort((left, right) => this.compareNames(left.checkName, right.checkName));
  }

  /**
   * Folds this run into the state: each result but a `notRun` one replaces its check's entry, every other entry stays.
   *
   * @param previous - the state the previous run left.
   * @param results - how each check that ran this time ended.
   * @param now - the run's time, written as each result's `lastRunAt`.
   * @param intervals - the schedule interval of each check that has one; an entry absent here keeps the interval
   *   the previous state held.
   * @returns the next state, checks sorted by name.
   */
  toNextState(
    previous: IMonitorState,
    results: readonly IMonitorCheckResult[],
    now: Date,
    intervals: readonly IScheduleInterval[] = [],
  ): IMonitorState {
    const entries = this.indexByName(previous.checks);
    for (const result of results.filter(({ status }) => status !== MonitorCheckStatus.notRun)) {
      const interval = intervals.find((candidate) => candidate.checkName === result.name);
      entries.set(
        result.name,
        this.nextEntry(result, entries.get(result.name), now, interval?.intervalMs),
      );
    }
    const checks = [...entries.values()].sort((left, right) =>
      this.compareNames(left.name, right.name),
    );
    return { schemaVersion: 1, checks };
  }

  /**
   * Marks each change a run stores before it has sent any alert (F50, appendix 2 §G): the entry keeps what the channels
   * were last told, so a later run still finds the change when this one dies. {@link toNextState} writes no mark, so the
   * state a run leaves after its alerts has none for the checks it reached.
   *
   * @param next - the next state, from `toNextState`.
   * @param previous - the state the run started from; a mark it holds is carried on, as that change is still untold.
   * @param transitions - what the run would tell now.
   * @returns the state with `lastTold` on each check that has a transition.
   */
  holdUntold(
    next: IMonitorState,
    previous: IMonitorState,
    transitions: readonly ICheckTransition[],
  ): IMonitorState {
    const previousByName = this.indexByName(previous.checks);
    const untoldNames = new Set(transitions.map(({ checkName }) => checkName));
    const checks = next.checks.map((check) =>
      untoldNames.has(check.name)
        ? { ...check, lastTold: this.resolveTold(previousByName.get(check.name)) }
        : check,
    );
    return { schemaVersion: 1, checks };
  }

  /**
   * Decides which PagerDuty event, if any, one check sends to one channel this run (M17 design §5.6, G-11).
   *
   * @param result - how the check ended this run; `failed` and `skipped` count as failing.
   * @param previous - the check's entry in the state the previous run left; `undefined` when it has none.
   * @param channelName - the PagerDuty channel's name.
   * @returns `trigger` when failing and the channel holds no open incident for the check (the change to failing,
   *   or a trigger the previous run did not deliver, retryable or refused); `resolve` when passing and it holds one
   *   (a resolve that failed retryably is decided again on the next passing run); otherwise `null`,
   *   as for a check that was not run.
   */
  decideIncidentAction(
    result: IMonitorCheckResult,
    previous: IMonitorCheckState | undefined,
    channelName: string,
  ): PagerDutyEventAction | null {
    if (result.status === MonitorCheckStatus.notRun) {
      return null;
    }
    const isOpen = previous?.openIncidents?.includes(channelName) ?? false;
    const isPassing = result.status === MonitorCheckStatus.passed;
    if (isPassing) {
      return isOpen ? PagerDutyEventAction.resolve : null;
    }
    return isOpen ? null : PagerDutyEventAction.trigger;
  }

  /**
   * Folds what came of this run's PagerDuty events into the state (M17 design §5.6, appendix §A.6, ruling R18): a
   * delivered trigger opens the channel's incident on the check; a resolve closes it when delivered and also when
   * refused (`400`), as the same body would be refused on every later run. A retryable failure, and a refused
   * trigger (the incident never opened), change nothing, so the next run decides them again.
   *
   * @param state - the next state, from `toNextState`.
   * @param outcomes - one per event sent this run.
   * @returns the state with each touched check's `openIncidents` sorted, and removed when it is empty.
   */
  applyIncidentOutcomes(
    state: IMonitorState,
    outcomes: readonly IPagerDutyIncidentOutcome[],
  ): IMonitorState {
    const settledByCheck = new Map<string, IPagerDutyIncidentOutcome[]>();
    for (const outcome of outcomes) {
      if (outcome.status === PagerDutyEventStatus.retryable) {
        continue;
      }
      const settled = settledByCheck.get(outcome.checkName);
      if (settled === undefined) {
        settledByCheck.set(outcome.checkName, [outcome]);
      } else {
        settled.push(outcome);
      }
    }
    const checks = state.checks.map((check) => {
      const settled = settledByCheck.get(check.name);
      return settled === undefined ? check : this.withIncidentOutcomes(check, settled);
    });
    return { schemaVersion: 1, checks };
  }

  /**
   * Trims each check's `openIncidents` to the channels routed to it this run (M17 design §5.6): a channel removed
   * from `config.yml`, or no longer named in the check's `alerts:`, would never get an event again, so its name
   * would stay for good.
   *
   * @param state - the next state.
   * @param routedChannels - each check that ran to the names of the channels routed to it, from the fan-out; a
   *   check absent here did not run and keeps its entry.
   * @returns the state with the unrouted names dropped, and `openIncidents` removed where it empties.
   */
  dropUnroutedIncidents(
    state: IMonitorState,
    routedChannels: ReadonlyMap<string, readonly string[]>,
  ): IMonitorState {
    const checks = state.checks.map((check) => {
      const routed = routedChannels.get(check.name);
      if (routed === undefined || check.openIncidents === undefined) {
        return check;
      }
      const { openIncidents, ...entry } = check;
      const kept = openIncidents.filter((channelName) => routed.includes(channelName));
      return kept.length === 0 ? entry : { ...entry, openIncidents: kept };
    });
    return { schemaVersion: 1, checks };
  }

  private withIncidentOutcomes(
    check: IMonitorCheckState,
    settled: readonly IPagerDutyIncidentOutcome[],
  ): IMonitorCheckState {
    const { openIncidents = [], ...entry } = check;
    const open = new Set(openIncidents);
    for (const outcome of settled) {
      const isResolve = outcome.action === PagerDutyEventAction.resolve;
      const isDelivered = outcome.status === PagerDutyEventStatus.delivered;
      if (isResolve) {
        open.delete(outcome.channelName);
      } else if (isDelivered) {
        open.add(outcome.channelName);
      }
    }
    if (open.size === 0) {
      return entry;
    }
    return {
      ...entry,
      openIncidents: [...open].sort((left, right) => this.compareNames(left, right)),
    };
  }

  private transitionOf(
    result: IMonitorCheckResult,
    previous: IMonitorCheckState | undefined,
    input: ITransitionInput,
  ): ICheckTransition {
    const told = this.resolveTold(previous);
    const lastRunAt = told.lastRunAt === null ? null : new Date(told.lastRunAt);
    const gapMs = lastRunAt === null ? null : input.now.getTime() - lastRunAt.getTime();
    const interval = input.intervals.find((candidate) => candidate.checkName === result.name);
    const intervalMs =
      interval === undefined ? null : Math.max(interval.intervalMs, input.runnerIntervalMs ?? 0);
    return {
      checkName: result.name,
      ...this.compareFailures(result, previous, input.now),
      missedRuns:
        gapMs === null || intervalMs === null
          ? 0
          : Math.max(0, this.countMissedRuns(gapMs, intervalMs) - result.overlapSkipped),
      lastRunAt,
      gapMs,
      intervalMs,
    };
  }

  /** What the channels know of the check: what they were last told, else its entry. */
  private resolveTold(previous: IMonitorCheckState | undefined): IToldCheckState {
    const { lastRunAt, consecutiveFailures, failingSince } =
      previous?.lastTold ?? previous ?? neverToldState;
    return { lastRunAt, consecutiveFailures, failingSince };
  }

  /**
   * Whether an outage starts or ends with this result, for a channel that knows what it was last told, and when it
   * began: one a run found and died before telling began with that run.
   */
  private compareFailures(
    result: IMonitorCheckResult,
    previous: IMonitorCheckState | undefined,
    now: Date,
  ): Pick<ICheckTransition, 'isRecovered' | 'isNewlyFailing' | 'failedRuns' | 'failingSince'> {
    const isPassing = result.status === MonitorCheckStatus.passed;
    const told = this.resolveTold(previous);
    const isUnchanged = isPassing === (told.consecutiveFailures === 0);
    if (isUnchanged) {
      return { isRecovered: false, isNewlyFailing: false, failedRuns: 0, failingSince: null };
    }
    if (!isPassing) {
      const failingSince = new Date(previous?.failingSince ?? now);
      return { isRecovered: false, isNewlyFailing: true, failedRuns: 0, failingSince };
    }
    return {
      isRecovered: true,
      isNewlyFailing: false,
      failedRuns: told.consecutiveFailures,
      failingSince: told.failingSince === null ? null : new Date(told.failingSince),
    };
  }

  private countMissedRuns(gapMs: number, intervalMs: number): number {
    return gapMs > missedRunGapFactor * intervalMs ? Math.floor(gapMs / intervalMs) - 1 : 0;
  }

  private nextEntry(
    result: IMonitorCheckResult,
    previous: IMonitorCheckState | undefined,
    now: Date,
    intervalMs: number | undefined,
  ): IMonitorCheckState {
    const instant = now.toISOString();
    const isPassing = result.status === MonitorCheckStatus.passed;
    const entry: IMonitorCheckState = {
      name: result.name,
      lastRunAt: instant,
      lastStatus: result.status,
      ...this.nextFailureRun(isPassing, previous, instant),
      scheduleIntervalMs: intervalMs ?? previous?.scheduleIntervalMs ?? null,
    };
    if (previous?.openIncidents !== undefined) {
      entry.openIncidents = previous.openIncidents;
    }
    if (previous?.lastClaimSeq !== undefined) {
      entry.lastClaimSeq = previous.lastClaimSeq;
    }
    return entry;
  }

  private nextFailureRun(
    isPassing: boolean,
    previous: IMonitorCheckState | undefined,
    instant: string,
  ): Pick<IMonitorCheckState, 'consecutiveFailures' | 'failingSince'> {
    if (isPassing) {
      return { consecutiveFailures: 0, failingSince: null };
    }
    return {
      consecutiveFailures: (previous?.consecutiveFailures ?? 0) + 1,
      failingSince: previous?.failingSince ?? instant,
    };
  }

  private indexByName(checks: readonly IMonitorCheckState[]): Map<string, IMonitorCheckState> {
    return new Map(checks.map((check) => [check.name, check]));
  }

  private compareNames(left: string, right: string): number {
    if (left === right) {
      return 0;
    }
    return left < right ? -1 : 1;
  }
}
