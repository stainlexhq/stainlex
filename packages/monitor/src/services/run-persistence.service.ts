import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { reportFileUnwritableCode } from '../constants/monitor-defaults.constant.js';
import { sameObjectWriteGapMs } from '../constants/partial-run-write.constant.js';
import {
  defaultFailureDetailKept,
  defaultHistoryKeepDays,
  historyConflictCode,
  historyUnwritableCode,
} from '../constants/run-history.constant.js';
import { PartialWriteOutcome } from '../enums/partial-write-outcome.enum.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IMonitorModuleParts } from '../interfaces/i-monitor-module-parts.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IPartialRunScope } from '../interfaces/i-partial-run-scope.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import type { IRunCompletionScope } from '../interfaces/i-run-completion-scope.js';
import type { IRunHistorySource } from '../interfaces/i-run-history-source.js';
import type { IRunHistoryWriteScope } from '../interfaces/i-run-history-write-scope.js';
import type { IRunReportInput } from '../interfaces/i-run-report-input.js';
import type { ISlackRunLinks } from '../interfaces/i-slack-run-links.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { MonitorDashboardService } from './monitor-dashboard.service.js';
import { toMonitorStateText } from './monitor-state-text.function.js';
import { replaceOwnedDocument } from './owned-document-write.function.js';
import { HtmlRunReportService } from './html-run-report.service.js';
import { RunHistoryService } from './run-history.service.js';
import { RunReportService } from './run-report.service.js';
import { createRunHistoryProgress } from './run-write-progress.function.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import { StatusFeedWriteService } from './status-feed-write.service.js';

/**
 * Keeps what a run decided (F48, design §5 step 8 and the report file; M16 design §10 and §13.9; M17 design §4.5): the
 * state through `IMonitorStateStore`, then the run history through `IRunHistoryStore` when the request names one, then
 * the dashboard site rebuilt from it when the request names a prefix (task 1216), then the HTML report through
 * `IRunReportStore`.
 *
 * @remarks
 * Neither failure loses the run. A state write the store refuses as a conflict is `Monitor/StateConflict` (Warning),
 * any other refusal `Monitor/StateUnwritable` (Error); a report that cannot be written is
 * `Monitor/ReportFileUnwritable` (Error). Each is added to the run report, the state's before the HTML report is
 * rendered, so the saved report names it. A store that rejects rather than answering (the JSON file store) rejects
 * the run, as before M16. History fails open: its `Monitor/HistoryUnwritable`, `Monitor/HistoryConflict` and
 * `Monitor/HistoryUnreadable` are Warnings, added before the HTML report is rendered. Every message is redacted against
 * the run's set.
 */
export class RunPersistenceService {
  private readonly diagnostics = new CheckFileDiagnosticService(new KeyPathService());

  private readonly htmlReports = new HtmlRunReportService();

  private readonly reports = new RunReportService();

  private readonly redaction = new SecretRedactionService();

  private readonly history = new RunHistoryService();

  private readonly statusFeeds = new StatusFeedWriteService();

  private readonly dashboards: MonitorDashboardService;

  /**
   * @param parts - the state store, the report store, the factory of the run history store, and the clock and timer that
   *   keep two writes of one object apart.
   */
  constructor(
    private readonly parts: Pick<
      IMonitorModuleParts,
      'stateStore' | 'reportStore' | 'createRunHistoryStore' | 'clock' | 'timer'
    >,
  ) {
    this.dashboards = new MonitorDashboardService(parts.createRunHistoryStore, parts.reportStore);
  }

  /**
   * Writes the state, then the run history when the request names one, then the HTML report when the request names a
   * report path. A run whose store could not be read writes no state: the stored one stays, and the run's
   * `Monitor/StateUnreadable` diagnostic says why. A request with no history builds no history store and writes and
   * reads no history.
   *
   * @param input - the run's redacted report input, transitions and notifications applied.
   * @param nextState - the state to keep.
   * @param transitions - what changed for each check, for the HTML report.
   * @param scope - the run's request (the state and report paths), the revision it read and its links.
   * @returns the final run report, with any `Monitor/StateConflict`, `Monitor/StateUnwritable`, `Monitor/History*` or
   *   `Monitor/ReportFileUnwritable` diagnostic added.
   */
  async persist(
    input: IRunReportInput,
    nextState: IMonitorState,
    transitions: readonly ICheckTransition[],
    scope: IRunCompletionScope,
  ): Promise<IMonitorRunReport> {
    const { statePath, reportPath } = scope.request;
    await this.waitOutWriteLimit(scope.progress?.lastWriteEndedAt ?? null);
    const stateFailure = scope.isStateUnreadable
      ? null
      : this.toStateDiagnostic(
          await this.writeState(nextState, scope),
          statePath,
          scope.links.redactionSet,
        );
    const withState =
      stateFailure === null
        ? input
        : { ...input, diagnostics: [...input.diagnostics, stateFailure] };
    const stateReport = this.reports.buildReport(withState);
    const historyWarnings = [
      ...(await this.recordHistory(stateReport, nextState, scope)),
      ...(await this.rebuildDashboard(scope)),
    ];
    const persisted = { ...withState, diagnostics: [...withState.diagnostics, ...historyWarnings] };
    // Warnings never change whether the run fails, so the report gains them without being built again.
    const report = {
      ...stateReport,
      diagnostics: [...stateReport.diagnostics, ...historyWarnings],
    };
    if (reportPath === null) {
      return report;
    }
    const reportFailure = await this.writeReport(reportPath, report, transitions, scope.links);
    return reportFailure === null
      ? report
      : this.reports.buildReport({
          ...persisted,
          diagnostics: [...persisted.diagnostics, reportFailure],
        });
  }

  /**
   * Writes the state and the history of a run whose checks still go (F50, appendix 2 §G): no HTML report, no dashboard
   * and no prune, which wait for the run's end, and no diagnostic, as the write at the end raises what still fails.
   *
   * @param input - the redacted input over the checks that have ended.
   * @param nextState - the state to keep, each change in it marked as not told.
   * @param scope - the run's request, the state it read and its `progress`.
   * @param signal - aborts when this write is given up: no further store call is made.
   * @returns whether all is stored; `stopped` when another run wrote the state or the summary. A store that rejects
   *   rejects here too.
   */
  async persistPartial(
    input: IRunReportInput,
    nextState: IMonitorState,
    scope: IPartialRunScope,
    signal: AbortSignal,
  ): Promise<PartialWriteOutcome> {
    const { stored, stopped } = PartialWriteOutcome;
    try {
      const state = scope.isStateUnreadable ? null : await this.writeState(nextState, scope);
      if (state?.isConflict === true || signal.aborted) {
        return stopped;
      }
      const report = this.reports.buildReport(input);
      const warnings = await this.recordHistory(report, nextState, scope, signal);
      const isStored = state?.isWritten !== false && warnings.length === 0;
      return isStored ? stored : this.toUnstoredOutcome(warnings);
    } finally {
      scope.progress.lastWriteEndedAt = this.parts.clock.now();
    }
  }

  /** Whether a run whose finished checks are not all stored may try again: not when another run wrote the summary. */
  private toUnstoredOutcome(warnings: readonly IDiagnostic[]): PartialWriteOutcome {
    return warnings.some(this.isHistoryConflict)
      ? PartialWriteOutcome.stopped
      : PartialWriteOutcome.failed;
  }

  /** Whether a Warning says that another run wrote the location's summary. */
  private readonly isHistoryConflict = ({ code }: IDiagnostic): boolean =>
    code === historyConflictCode;

  /** Replaces the state, over the revision the run read or wrote last. */
  private writeState(
    nextState: IMonitorState,
    { request, previousRevision, progress }: IRunCompletionScope,
  ): Promise<IMonitorStateWriteOutcome> {
    const { stateStore } = this.parts;
    return replaceOwnedDocument(
      {
        toText: toMonitorStateText,
        write: (state: IMonitorState, revision) =>
          stateStore.write(request.statePath, state, revision),
        read: async () => {
          const { state, revision } = await stateStore.read(request.statePath);
          return { text: toMonitorStateText(state), revision };
        },
      },
      nextState,
      progress?.state ?? { revision: previousRevision, lastText: null },
    );
  }

  /** Waits until {@link sameObjectWriteGapMs} have passed since the run's last partial write; not at all after none. */
  private async waitOutWriteLimit(lastWriteEndedAt: Date | null): Promise<void> {
    const sinceMs =
      lastWriteEndedAt === null
        ? sameObjectWriteGapMs
        : this.parts.clock.now().getTime() - lastWriteEndedAt.getTime();
    if (sinceMs < sameObjectWriteGapMs) {
      await this.parts.timer.wait(sameObjectWriteGapMs - sinceMs, new AbortController().signal);
    }
  }

  /**
   * Writes the run's history when the request names where it is kept (M17 design §4.5): the record, the failure details
   * and the location's summary, then its status feed (F50, appendix 2 §G), through the store `createRunHistoryStore`
   * builds for it. The feed has no precondition, so it is left alone when another run has written the summary.
   *
   * @param report - the run's report, its state diagnostic included.
   * @param nextState - the state kept, whose `lastClaimSeq` the summary keeps for the other locations.
   * @param scope - the request's history value and location, the settings' `history.keepDays` and the run's secrets.
   * @param partialSignal - set while the run's checks still go; aborts when that write is given up.
   * @returns the history's Warnings; none when the request names no history (no store is built) or the report has no
   *   run id, which `MonitorRunService` stamps on every run. A store that cannot be built is one
   *   `Monitor/HistoryUnwritable`: history never fails the run.
   */
  private async recordHistory(
    report: IMonitorRunReport,
    nextState: IMonitorState,
    scope: IRunCompletionScope,
    partialSignal?: AbortSignal,
  ): Promise<IDiagnostic[]> {
    const { history, location } = scope.request;
    const { runId } = report;
    if (history === null || runId === undefined) {
      return [];
    }
    let store: IRunHistoryStore;
    try {
      store = this.parts.createRunHistoryStore(history);
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      return [
        this.diagnostics.build(
          historyUnwritableCode,
          DiagnosticSeverity.warning,
          this.redaction.redact(
            `The run history store cannot be built: ${cause}.`,
            scope.links.redactionSet,
          ),
          { file: history, line: 1, column: 1, keyPath: '' },
        ),
      ];
    }
    const source = this.mapToHistorySource(report, runId, location, nextState);
    const historyScope = { ...this.mapToHistoryScope(store, history, scope), partialSignal };
    const warnings = await this.history.record(source, historyScope);
    return warnings.some(this.isHistoryConflict)
      ? warnings
      : [
          ...warnings,
          ...(await this.statusFeeds.writeFeed(source, nextState, scope, historyScope)),
        ];
  }

  /** Where and how the run's history is written: the store, the settings' retention and the run's secrets. */
  private mapToHistoryScope(
    store: IRunHistoryStore,
    history: string,
    scope: IRunCompletionScope,
  ): IRunHistoryWriteScope {
    return {
      store,
      history,
      keepDays: scope.settings.history?.keepDays ?? defaultHistoryKeepDays,
      failureDetailKept: scope.settings.history?.failureDetailKept ?? defaultFailureDetailKept,
      clock: this.parts.clock,
      timer: this.parts.timer,
      redactionSet: scope.links.redactionSet,
      progress: scope.progress?.history ?? createRunHistoryProgress(),
    };
  }

  /**
   * Rewrites the dashboard site from the history just written, when the request names a prefix and a history (M17
   * design §4.7, task 1216): the same call `monitor dashboard` makes, after the history write.
   *
   * @param scope - the request's history value and dashboard prefix, and the run's secrets.
   * @returns the dashboard's Warnings, redacted; none when no prefix or no history is named. A page that cannot be
   *   written is `Monitor/DashboardUnwritable`: the dashboard never changes the run, so the outcome's `isFailing`
   *   (the standalone command's exit code) is ignored here.
   */
  private async rebuildDashboard(scope: IRunCompletionScope): Promise<IDiagnostic[]> {
    const { history, dashboard } = scope.request;
    if (history === null || dashboard === null) {
      return [];
    }
    const outcome = await this.dashboards.write({
      histories: [history],
      outputPrefix: dashboard,
      includesExcerpts: scope.request.includesDashboardExcerpts,
    });
    return outcome.diagnostics.map((diagnostic) => ({
      ...diagnostic,
      message: this.redaction.redact(diagnostic.message, scope.links.redactionSet),
    }));
  }

  /**
   * The history source of a stamped report: its identity, deliveries and heartbeat read from the report, and the open
   * quorum claim each check's state has seen.
   */
  private mapToHistorySource(
    report: IMonitorRunReport,
    runId: string,
    requestLocation: string,
    nextState: IMonitorState,
  ): IRunHistorySource {
    return {
      report,
      runId,
      location: report.location ?? requestLocation,
      deliveries: report.deliveries ?? [],
      heartbeat: report.heartbeat ?? null,
      lastClaimSeqs: new Map(
        nextState.checks.flatMap(({ name, lastClaimSeq }): Array<[string, number]> =>
          lastClaimSeq === undefined ? [] : [[name, lastClaimSeq]],
        ),
      ),
    };
  }

  /**
   * The state write's diagnostic.
   *
   * @returns `null` once written, else `Monitor/StateConflict` for a conflict and `Monitor/StateUnwritable` otherwise.
   */
  private toStateDiagnostic(
    outcome: IMonitorStateWriteOutcome,
    statePath: string,
    redactionSet: IRedactionSet,
  ): IDiagnostic | null {
    if (outcome.isWritten) {
      return null;
    }
    const cause = outcome.problem ?? 'the store gave no reason';
    const location = { file: statePath, line: 1, column: 1, keyPath: '' };
    if (outcome.isConflict) {
      return this.diagnostics.build(
        'Monitor/StateConflict',
        DiagnosticSeverity.warning,
        this.redaction.redact(
          `The state changed since this run read it, so this run's state was not written: ${cause}.`,
          redactionSet,
        ),
        location,
      );
    }
    return this.diagnostics.build(
      'Monitor/StateUnwritable',
      DiagnosticSeverity.error,
      this.redaction.redact(`The state cannot be written: ${cause}.`, redactionSet),
      location,
    );
  }

  /**
   * Writes the HTML run report through the report store; a failure never loses the run.
   *
   * @returns `null` once written, else a `Monitor/ReportFileUnwritable` Error naming the path and the cause.
   */
  private async writeReport(
    path: string,
    report: IMonitorRunReport,
    transitions: readonly ICheckTransition[],
    links: ISlackRunLinks,
  ): Promise<IDiagnostic | null> {
    try {
      await this.parts.reportStore.write(path, this.htmlReports.render(report, transitions, links));
      return null;
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error);
      return this.diagnostics.build(
        reportFileUnwritableCode,
        DiagnosticSeverity.error,
        this.redaction.redact(
          `The run report file cannot be written: ${cause}.`,
          links.redactionSet,
        ),
        { file: path, line: 1, column: 1, keyPath: '' },
      );
    }
  }
}
