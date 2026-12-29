import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import {
  historyUnreadableCode,
  historyUnwritableCode,
  utcDayLength,
} from '../constants/run-history.constant.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IRunCompletionScope } from '../interfaces/i-run-completion-scope.js';
import type { IRunHistorySource } from '../interfaces/i-run-history-source.js';
import type { IRunHistoryWriteScope } from '../interfaces/i-run-history-write-scope.js';
import type { IStatusFeed } from '../interfaces/i-status-feed.js';
import type { IStatusFeedRead } from '../interfaces/i-status-feed-read.js';
import type { IStatusFeedSource } from '../interfaces/i-status-feed-source.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import { StatusFeedService } from './status-feed.service.js';

/**
 * Keeps the status feed beside the run history (F50, appendix 2 §G): reads the feed as it was before the run once, and
 * replaces it with each write of the run.
 *
 * @remarks
 * One read a run and one write each time the run writes. It fails open, as history does: every problem is a Warning and
 * nothing rejects. A location's runs never overlap, so the write needs no precondition of its own; a run that finds
 * another has written the summary does not come here.
 */
export class StatusFeedWriteService {
  private readonly diagnostics = new CheckFileDiagnosticService(new KeyPathService());

  private readonly redaction = new SecretRedactionService();

  private readonly feeds = new StatusFeedService();

  /**
   * Folds the run into the location's feed and writes it.
   *
   * @param source - the run's report and identity.
   * @param nextState - the state the run leaves, whose outages the feed repeats.
   * @param run - the run's settings, loaded checks and secrets.
   * @param scope - the history store and what the run has written, which keeps the feed read.
   * @returns the Warnings raised, redacted; a store that keeps no feed says so once a day, and a write of a run whose
   *   checks still go says nothing once it was given up.
   */
  async writeFeed(
    source: IRunHistorySource,
    nextState: IMonitorState,
    run: IRunCompletionScope,
    scope: IRunHistoryWriteScope,
  ): Promise<IDiagnostic[]> {
    if (this.isGivenUp(scope)) {
      return [];
    }
    try {
      const read = await this.readFeedBefore(source.location, scope);
      if (this.isGivenUp(scope)) {
        return [];
      }
      const refusal = this.findWriteRefusal(read, scope);
      if (refusal !== null) {
        return refusal;
      }
      const feed = this.feeds.buildFeed(
        read.feed,
        this.mapToFeedSource(source, nextState, run, scope),
      );
      const readWarnings =
        read.problem === null ? [] : [this.warnUnread(read.problem, 'starts afresh', scope)];
      return [...readWarnings, ...(await this.replaceFeed(feed, scope))];
    } catch (error) {
      return [this.warnUnwritten(error instanceof Error ? error.message : String(error), scope)];
    }
  }

  /** Whether this write was given up while the run's checks still go, so it must make no further store call. */
  private isGivenUp({ partialSignal }: IRunHistoryWriteScope): boolean {
    return partialSignal?.aborted === true;
  }

  /**
   * The Warnings of a feed that must not be written: the store keeps none, or the stored one could not be reached and
   * would be lost; `null` when it can be written.
   */
  private findWriteRefusal(
    read: IStatusFeedRead,
    scope: IRunHistoryWriteScope,
  ): IDiagnostic[] | null {
    if (read.isUnsupported === true) {
      return this.isFirstRunOfDay(scope) ? [this.warnUnwritten(read.problem, scope)] : [];
    }
    return read.isAccessFailure ? [this.warnUnread(read.problem, 'was not updated', scope)] : null;
  }

  /**
   * Whether this is the last write of the location's first run of the UTC day, the one that prunes: a store that keeps no
   * feed says so then, and not on every run of the day.
   */
  private isFirstRunOfDay({ partialSignal, progress, clock }: IRunHistoryWriteScope): boolean {
    const lastDay = progress.summaryBefore?.summary?.updatedAt.slice(0, utcDayLength);
    return (
      partialSignal === undefined && lastDay !== clock.now().toISOString().slice(0, utcDayLength)
    );
  }

  /** What the feed is built from; a write with a partial signal is one of a run whose checks still go. */
  private mapToFeedSource(
    { report, runId, location }: IRunHistorySource,
    nextState: IMonitorState,
    run: IRunCompletionScope,
    { clock, partialSignal, redactionSet }: IRunHistoryWriteScope,
  ): IStatusFeedSource {
    const minFailingLocations = run.settings.quorum?.minFailingLocations ?? 1;
    return {
      report,
      runId,
      location,
      nextState,
      isStateUnreadable: run.isStateUnreadable,
      loadedCheckNames: run.loadedCheckNames,
      schedulesByCheck: run.schedulesByCheck,
      minFailingLocations: run.isSettingsInvalid ? null : minFailingLocations,
      runnerIntervalMs: run.request.runnerIntervalMs,
      redactionSet,
      writtenAt: clock.now(),
      isRunFinished: partialSignal === undefined,
    };
  }

  /** Writes the feed, and gives the Warning when that fails. */
  private async replaceFeed(
    feed: IStatusFeed,
    scope: IRunHistoryWriteScope,
  ): Promise<IDiagnostic[]> {
    const outcome = await scope.store.writeFeed(feed);
    return outcome.isWritten ? [] : [this.warnUnwritten(outcome.problem, scope)];
  }

  /** The feed as it was before the run, from the store only once: a later read would hold the run already. */
  private async readFeedBefore(
    location: string,
    { store, progress }: IRunHistoryWriteScope,
  ): Promise<IStatusFeedRead> {
    if (progress.feedBefore !== null) {
      return progress.feedBefore;
    }
    const read = await store.readFeed(location);
    if (!read.isAccessFailure) {
      progress.feedBefore = read;
    }
    return read;
  }

  private warnUnread(
    problem: string | null,
    consequence: string,
    scope: IRunHistoryWriteScope,
  ): IDiagnostic {
    const cause = problem ?? 'the store gave no reason';
    const message = `The status feed cannot be read, so it ${consequence}: ${cause}.`;
    return this.warn(historyUnreadableCode, message, scope);
  }

  private warnUnwritten(problem: string | null, scope: IRunHistoryWriteScope): IDiagnostic {
    const cause = problem ?? 'the store gave no reason';
    return this.warn(historyUnwritableCode, `The status feed cannot be written: ${cause}.`, scope);
  }

  /** A redacted Warning located at the `--history` value. */
  private warn(code: string, message: string, scope: IRunHistoryWriteScope): IDiagnostic {
    return this.diagnostics.build(
      code,
      DiagnosticSeverity.warning,
      this.redaction.redact(message, scope.redactionSet),
      { file: scope.history, line: 1, column: 1, keyPath: '' },
    );
  }
}
