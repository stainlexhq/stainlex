import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import {
  historyConflictCode,
  historyFailureSummaryMaxLength,
  historyUnreadableCode,
  historyUnwritableCode,
  utcDayLength,
} from '../constants/run-history.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IRunFailureDetail } from '../interfaces/i-run-failure-detail.js';
import type { IRunHistoryCheckFacts } from '../interfaces/i-run-history-check-facts.js';
import type { IRunHistoryCheck } from '../interfaces/i-run-history-check.js';
import type { IRunHistoryCheckFailure } from '../interfaces/i-run-history-check-failure.js';
import type { IRunHistoryRecord } from '../interfaces/i-run-history-record.js';
import type { IRunHistoryScope } from '../interfaces/i-run-history-scope.js';
import type { IRunHistorySource } from '../interfaces/i-run-history-source.js';
import type { IRunHistorySummaryRead } from '../interfaces/i-run-history-summary-read.js';
import type { IRunHistoryWriteScope } from '../interfaces/i-run-history-write-scope.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { RunHistorySummaryService } from './run-history-summary.service.js';
import { RunHistoryWriteService } from './run-history-write.service.js';
import { RunReportService } from './run-report.service.js';
import { createRunHistoryProgress } from './run-write-progress.function.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import { describeStepFailure } from './step-failure-text.function.js';

/**
 * Keeps a run in its history (F48 M17, design §4.4 and §4.5, G-3 (a), G-4 (c)): builds the compact run record and the
 * failed checks' details from the run report, and writes them and the location's folded summary through
 * `IRunHistoryStore`.
 *
 * @remarks
 * History fails open: {@link record} never rejects. A record or detail that cannot be written is
 * `Monitor/HistoryUnwritable`, a summary that changed since it was read `Monitor/HistoryConflict` and one that cannot
 * be read `Monitor/HistoryUnreadable`, all Warnings, so history never fails a run or blocks an alert. Every message is
 * redacted against the run's set.
 *
 * Every string copied into a record or a failure detail is redacted here against the run's set, whatever the caller
 * passed, so the summary, which is folded from the record, holds none either. Check names are kept as written: they
 * are schema-constrained keys, as the run report keeps them.
 */
export class RunHistoryService {
  private readonly diagnostics = new CheckFileDiagnosticService(new KeyPathService());

  private readonly redaction = new SecretRedactionService();

  private readonly reports = new RunReportService(this.redaction);

  private readonly writes = new RunHistoryWriteService();

  /** @param summaries - folds a record into its location's summary. */
  constructor(private readonly summaries = new RunHistorySummaryService()) {}

  /**
   * Writes a run's history: the record first, create-only; then the failure details while the summary is read; then
   * the folded summary over the revision read. A record that is not written stops there, so a summary never counts a
   * run whose record is missing and a repeated run is never counted twice. A run that writes while its checks go calls
   * this several times with one `scope.progress`: each write replaces the one before it, and the summary is folded anew
   * from what it was before the run (F50, appendix 2 §G).
   *
   * @param source - the run's report and identity.
   * @param scope - the store, the `--history` value, the summary's `keepDays` and the run's secrets.
   * @returns the Warnings raised, empty when everything was written; never rejects.
   */
  async record(source: IRunHistorySource, scope: IRunHistoryScope): Promise<IDiagnostic[]> {
    try {
      const progress = scope.progress ?? createRunHistoryProgress();
      return await this.writeHistory(source, { ...scope, progress });
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      return [
        this.warn(historyUnwritableCode, `The run history cannot be written: ${cause}.`, scope),
      ];
    }
  }

  /**
   * Builds a run's record (appendix §A.3): no step, request or response excerpt.
   *
   * @param source - the run's report and identity.
   * @param redactionSet - the run's secrets, removed from every string the record copies.
   * @returns the record, checks sorted by name and diagnostic codes unique and sorted.
   */
  mapToRecord(source: IRunHistorySource, redactionSet: IRedactionSet): IRunHistoryRecord {
    const { report } = source;
    const redact = (text: string): string => this.redaction.redact(text, redactionSet);
    return {
      schemaVersion: 1,
      runId: source.runId,
      location: source.location,
      label: redact(report.label),
      startedAt: report.startedAt,
      finishedAt: report.finishedAt,
      isFailing: report.isFailing,
      deliveries: source.deliveries.map((delivery) => ({
        ...delivery,
        channel: redact(delivery.channel),
        checks: [...delivery.checks],
        reason: delivery.reason === null ? null : redact(delivery.reason),
      })),
      heartbeat:
        source.heartbeat === null
          ? null
          : {
              ...source.heartbeat,
              url: redact(source.heartbeat.url),
              reason: source.heartbeat.reason === null ? null : redact(source.heartbeat.reason),
            },
      diagnosticCodes: [...new Set(report.diagnostics.map((diagnostic) => diagnostic.code))].sort(
        (left, right) => (left < right ? -1 : 1),
      ),
      checks: report.checks
        .map((check) => this.mapToRecordCheck(check, redactionSet))
        .sort((left, right) => (left.name < right.name ? -1 : 1)),
    };
  }

  /**
   * Builds the details of a run's failed checks (appendix §A.3, G-4 (c)): each check's full redacted result.
   *
   * @param source - the run's report and identity.
   * @param redactionSet - the run's secrets, removed from every step string of each check.
   * @returns one detail per failed check, in the report's order (by name); empty when none failed.
   */
  mapToFailureDetails(source: IRunHistorySource, redactionSet: IRedactionSet): IRunFailureDetail[] {
    return source.report.checks
      .filter((check) => check.status === MonitorCheckStatus.failed)
      .map((check) => ({
        runId: source.runId,
        location: source.location,
        startedAt: source.report.startedAt,
        check: this.reports.redactCheck(check, redactionSet),
      }));
  }

  /** Writes the record, then the details and the summary; see {@link record}. */
  private async writeHistory(
    source: IRunHistorySource,
    scope: IRunHistoryWriteScope,
  ): Promise<IDiagnostic[]> {
    const record = this.mapToStoredRecord(source, scope);
    const recordOutcome = await this.writes.writeRecord(record, scope);
    if (!recordOutcome.isWritten) {
      const cause = this.describeProblem(recordOutcome);
      const message = `The run record cannot be written, so this run is not in the history: ${cause}.`;
      return [this.warn(historyUnwritableCode, message, scope)];
    }
    if (this.isGivenUp(scope)) {
      return [];
    }
    const [detailWarnings, summaryRead] = await Promise.all([
      this.writeDetails(source, scope),
      this.writes.readSummaryBefore(record.location, scope),
    ]);
    if (this.isGivenUp(scope)) {
      return detailWarnings;
    }
    const summaryWarnings = await this.writeSummary(
      record,
      summaryRead,
      scope,
      source.lastClaimSeqs,
    );
    const pruneWarnings = await this.pruneOnFirstRunOfDay(record.location, summaryRead, scope);
    return [...detailWarnings, ...summaryWarnings, ...pruneWarnings];
  }

  /** Writes the detail of each failed check that has none stored yet, and gives the Warning of those that failed. */
  private async writeDetails(
    source: IRunHistorySource,
    scope: IRunHistoryWriteScope,
  ): Promise<IDiagnostic[]> {
    const details = this.mapToFailureDetails(source, scope.redactionSet).filter(
      ({ check }) => scope.progress.isDetailStoredByName.get(check.name) !== true,
    );
    const outcomes = await Promise.all(
      details.map((detail) => this.writes.writeFailureDetail(detail, scope)),
    );
    return this.toDetailWarnings(details, outcomes, scope);
  }

  /**
   * Prunes the location's old history (design §4.6, G-5 (a)) on the first run of each UTC day: when the summary this run
   * read was last written on an earlier UTC day, or is missing. A summary that could not be reached says nothing about
   * the day, so nothing is pruned, nor is anything while the run's checks still go: its last write prunes. The oldest
   * day kept is `keepDays - 1` days before today, today included, as the summary keeps its days.
   *
   * @returns one `Monitor/HistoryUnwritable` Warning when the prune fails, else none; never rejects.
   */
  private async pruneOnFirstRunOfDay(
    location: string,
    read: IRunHistorySummaryRead,
    scope: IRunHistoryScope,
  ): Promise<IDiagnostic[]> {
    const now = scope.clock.now();
    const today = now.toISOString().slice(0, utcDayLength);
    const isPrunedToday = read.summary?.updatedAt.slice(0, utcDayLength) === today;
    if (scope.partialSignal !== undefined || read.isAccessFailure || isPrunedToday) {
      return [];
    }
    const oldestKept = new Date(now);
    oldestKept.setUTCDate(oldestKept.getUTCDate() - (scope.keepDays - 1));
    try {
      await scope.store.prune(
        location,
        oldestKept.toISOString().slice(0, utcDayLength),
        scope.failureDetailKept,
      );
      return [];
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      return [
        this.warn(historyUnwritableCode, `The old run history cannot be pruned: ${cause}.`, scope),
      ];
    }
  }

  /** Whether this write was given up while the run's checks still go, so it must make no further store call. */
  private isGivenUp({ partialSignal }: IRunHistoryScope): boolean {
    return partialSignal?.aborted === true;
  }

  /**
   * The record to store now. While the checks still go it says so, and it counts no missed runs: the run has not told
   * them, so the run that does counts them, and no day holds them twice (F50, appendix 2 §G).
   */
  private mapToStoredRecord(source: IRunHistorySource, scope: IRunHistoryScope): IRunHistoryRecord {
    const record = this.mapToRecord(source, scope.redactionSet);
    return scope.partialSignal === undefined
      ? record
      : {
          ...record,
          checks: record.checks.map((check) => ({ ...check, missedRuns: 0 })),
          isRunFinished: false,
        };
  }

  /**
   * Folds the record into the summary read and writes it. A summary the store could not reach is left alone; one
   * whose content is unreadable starts afresh, which heals it.
   */
  private async writeSummary(
    record: IRunHistoryRecord,
    read: IRunHistorySummaryRead,
    scope: IRunHistoryWriteScope,
    lastClaimSeqs: IRunHistorySource['lastClaimSeqs'],
  ): Promise<IDiagnostic[]> {
    const cause = read.problem ?? 'the store gave no reason';
    if (read.isAccessFailure) {
      const message = `The run history summary cannot be read, so it was not updated: ${cause}.`;
      return [this.warn(historyUnreadableCode, message, scope)];
    }
    const readWarnings =
      read.problem === null
        ? []
        : [
            this.warn(
              historyUnreadableCode,
              `The run history summary cannot be read, so it starts afresh: ${cause}.`,
              scope,
            ),
          ];
    const summary = this.summaries.foldRecordIntoSummary(
      read.summary,
      record,
      scope.keepDays,
      lastClaimSeqs,
    );
    const outcome = await this.writes.writeSummary(summary, scope);
    return [...readWarnings, ...this.toSummaryWarnings(outcome, scope)];
  }

  /** One `Monitor/HistoryUnwritable` naming every failure detail that was not written, or none. */
  private toDetailWarnings(
    details: readonly IRunFailureDetail[],
    outcomes: readonly IMonitorStateWriteOutcome[],
    scope: IRunHistoryScope,
  ): IDiagnostic[] {
    const unwritten = outcomes
      .map((outcome, index) => ({ outcome, name: details[index]?.check.name ?? '' }))
      .filter(({ outcome }) => !outcome.isWritten);
    const [first] = unwritten;
    if (first === undefined) {
      return [];
    }
    const names = unwritten.map(({ name }) => name).join(', ');
    const message = `The failure details of ${names} cannot be written: ${this.describeProblem(first.outcome)}.`;
    return [this.warn(historyUnwritableCode, message, scope)];
  }

  /** The summary write's Warning: `Monitor/HistoryConflict` for a conflict, else `Monitor/HistoryUnwritable`. */
  private toSummaryWarnings(
    outcome: IMonitorStateWriteOutcome,
    scope: IRunHistoryScope,
  ): IDiagnostic[] {
    if (outcome.isWritten) {
      return [];
    }
    const cause = this.describeProblem(outcome);
    if (outcome.isConflict) {
      const message = `The run history summary changed since this run read it, so it was not written: ${cause}.`;
      return [this.warn(historyConflictCode, message, scope)];
    }
    const message = `The run history summary cannot be written: ${cause}.`;
    return [this.warn(historyUnwritableCode, message, scope)];
  }

  /** A check of the record: its outcome, and for a failed check where and why, redacted. */
  private mapToRecordCheck(
    check: IMonitorCheckResult,
    redactionSet: IRedactionSet,
  ): IRunHistoryCheck {
    return {
      name: check.name,
      status: check.status,
      attempts: check.attempts,
      durationMs: check.durationMs,
      recovered: check.recovered,
      missedRuns: check.missedRuns,
      failure:
        check.status === MonitorCheckStatus.failed
          ? this.mapToCheckFailure(this.reports.redactCheck(check, redactionSet))
          : null,
      ...this.mapToCheckFacts(check, redactionSet),
    };
  }

  /** The check file's path, description, schedule and alert names the result carries, redacted (ruling R35). */
  private mapToCheckFacts(
    check: IMonitorCheckResult,
    redactionSet: IRedactionSet,
  ): IRunHistoryCheckFacts {
    const redact = (text: string): string => this.redaction.redact(text, redactionSet);
    return {
      file: redact(check.file),
      ...(check.description === undefined ? {} : { description: redact(check.description) }),
      ...(check.schedule === undefined ? {} : { schedule: redact(check.schedule) }),
      ...(check.alerts === undefined ? {} : { alerts: check.alerts.map(redact) }),
    };
  }

  /**
   * The first failed step, which ended the attempt, and one line saying what did not hold; the check is already
   * redacted, so the line is cut after redaction and a secret is never left half matched.
   */
  private mapToCheckFailure(check: IMonitorCheckResult): IRunHistoryCheckFailure {
    const step = check.steps.find((candidate) => candidate.status === MonitorStepStatus.failed);
    if (step === undefined) {
      return { stepIndex: 0, stepLabel: '', summary: 'failed before any step ran' };
    }
    const summary = describeStepFailure(step);
    return {
      stepIndex: step.index,
      stepLabel: step.label,
      summary:
        summary.length > historyFailureSummaryMaxLength
          ? `${summary.slice(0, historyFailureSummaryMaxLength - 1)}…`
          : summary,
    };
  }

  /** A write's problem, or a stand-in when the store gave none. */
  private describeProblem(outcome: IMonitorStateWriteOutcome): string {
    return outcome.problem ?? 'the store gave no reason';
  }

  /** A redacted Warning located at the `--history` value. */
  private warn(code: string, message: string, scope: IRunHistoryScope): IDiagnostic {
    return this.diagnostics.build(
      code,
      DiagnosticSeverity.warning,
      this.redaction.redact(message, scope.redactionSet),
      { file: scope.history, line: 1, column: 1, keyPath: '' },
    );
  }
}
