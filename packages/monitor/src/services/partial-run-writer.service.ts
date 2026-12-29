import {
  partialWriteIntervalMs,
  partialWriteTimeoutMs,
} from '../constants/partial-run-write.constant.js';
import { PartialWriteOutcome } from '../enums/partial-write-outcome.enum.js';
import type { IPartialRunScope } from '../interfaces/i-partial-run-scope.js';
import type { IRunReportInput } from '../interfaces/i-run-report-input.js';
import type { ITimer } from '../ports/timer.port.js';
import { CheckTransitionService } from './check-transition.service.js';
import { RunComparisonService } from './run-comparison.service.js';
import type { RunPersistenceService } from './run-persistence.service.js';

/**
 * Writes what a run has found while its checks still run (F50, appendix 2 §G), so a run its host kills has stored what
 * it learned.
 *
 * @remarks
 * Every {@link partialWriteIntervalMs} the finished checks go to the state and the history under the run's own id, each
 * write replacing the one before it. One write ends before the next begins, none is made while no other check has
 * finished, none starts once the checks have ended or the run's deadline for them has passed, and a failed one never
 * touches the run: the write at its end stores everything and reports what fails.
 *
 * No alert is sent here. A change these writes store is marked as not told yet (`IMonitorCheckState.lastTold`), and the
 * write at the run's end, after the alerts, leaves no mark. So when the run dies in between, the next run still finds
 * the change and sends it.
 */
export class PartialRunWriterService {
  private readonly comparisons = new RunComparisonService();

  private readonly transitions = new CheckTransitionService();

  /**
   * @param persistence - writes the state and the history.
   * @param timer - waits between two writes and bounds each.
   */
  constructor(
    private readonly persistence: RunPersistenceService,
    private readonly timer: ITimer,
  ) {}

  /**
   * Runs the checks, writing what has finished as they go.
   *
   * @param work - runs every check.
   * @param readFinished - the run's redacted input over the checks that have ended so far.
   * @param scope - the run's request, previous state, progress and deadline.
   * @param signal - the run's; once it aborts, nothing more is written or waited for.
   * @returns once the checks have ended and no write is under way; rejects only as `work` does.
   */
  async writeWhile(
    work: () => Promise<void>,
    readFinished: () => IRunReportInput,
    scope: IPartialRunScope,
    signal: AbortSignal,
  ): Promise<void> {
    const ended = new AbortController();
    const going = AbortSignal.any([signal, ended.signal]);
    const writing = this.writeRepeatedly(readFinished, scope, signal, going);
    try {
      await work();
    } finally {
      ended.abort();
      await writing;
    }
  }

  /** Waits and writes in turn until the checks have ended or a write says to stop. */
  private async writeRepeatedly(
    readFinished: () => IRunReportInput,
    scope: IPartialRunScope,
    signal: AbortSignal,
    going: AbortSignal,
  ): Promise<void> {
    let storedCount = 0;
    let outcome = PartialWriteOutcome.stored;
    while (outcome !== PartialWriteOutcome.stopped) {
      await this.timer.wait(partialWriteIntervalMs, going);
      if (going.aborted) {
        return;
      }
      const input = readFinished();
      if (input.results.length > storedCount) {
        outcome = await this.writeInTime(input, scope, signal);
        storedCount = outcome === PartialWriteOutcome.stored ? input.results.length : storedCount;
      }
    }
  }

  /**
   * One write, given up after {@link partialWriteTimeoutMs}, at the run's deadline for its checks or when the run is
   * interrupted: a store that hangs must not hold up the alerts. A write given up starts no further store call.
   */
  private async writeInTime(
    input: IRunReportInput,
    scope: IPartialRunScope,
    signal: AbortSignal,
  ): Promise<PartialWriteOutcome> {
    const { stopped, failed } = PartialWriteOutcome;
    const over = new AbortController();
    const writeBounded = (): Promise<PartialWriteOutcome> =>
      Promise.race([
        this.write(input, scope, over.signal).catch(() => failed),
        this.timer
          .wait(partialWriteTimeoutMs, AbortSignal.any([signal, over.signal]))
          .then(() => stopped),
      ]);
    try {
      const inTime = scope.deadline?.settleCheckWork(writeBounded, signal) ?? writeBounded();
      return (await inTime) ?? stopped;
    } finally {
      over.abort();
    }
  }

  /** Stores the finished checks, each change marked as not told yet. */
  private async write(
    finished: IRunReportInput,
    scope: IPartialRunScope,
    signal: AbortSignal,
  ): Promise<PartialWriteOutcome> {
    const { input, transitions, intervals } = this.comparisons.compareWithPrevious(finished, scope);
    const next = this.transitions.holdUntold(
      this.transitions.toNextState(scope.previous, input.results, input.startedAt, intervals),
      scope.previous,
      transitions,
    );
    return this.persistence.persistPartial(
      input,
      { ...next, ...(input.runId === undefined ? {} : { unfinishedRunId: input.runId }) },
      scope,
      signal,
    );
  }
}
