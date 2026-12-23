import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { dashboardUnwritableCode } from '../constants/dashboard.constant.js';
import { historyUnreadableCode } from '../constants/run-history.constant.js';
import type { IDashboardPage } from '../interfaces/i-dashboard-page.js';
import type { IMonitorDashboardRequest } from '../interfaces/i-monitor-dashboard-request.js';
import type { IMonitorWriteOutcome } from '../interfaces/i-monitor-write-outcome.js';
import type { IAlertClaimStore } from '../ports/alert-claim-store.port.js';
import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import type { IRunReportStore } from '../ports/run-report-store.port.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { DashboardModelService } from './dashboard-model.service.js';
import { HtmlDashboardService } from './html-dashboard.service.js';

/** A trailing `/` or `\` of an output prefix, dropped before a page path is joined to it. */
const trailingSeparator = /[/\\]+$/;

/** The cause of a rejected write, as its message. */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Writes the dashboard site from the run history (`monitor dashboard`, F48 M17, design §4.7, G-6 (a), G-7 (a)): reads
 * every history, renders the index and one page per check, and writes each page whole through `IRunReportStore`, so
 * every store that can hold a run report can hold the site.
 *
 * @remarks
 * Fails open, as history does: a summary that cannot be read is shown as unavailable and raises
 * `Monitor/HistoryUnreadable`, a page that cannot be written raises `Monitor/DashboardUnwritable`, both Warnings; an
 * empty history writes an index saying no run is recorded. `isFailing` is set only when a page was not written, so
 * the command exits `1` for a site it could not write.
 */
export class MonitorDashboardService {
  private readonly diagnostics = new CheckFileDiagnosticService(new KeyPathService());

  /**
   * @param createRunHistoryStore - the store of one `--history` value (the module part task 1213 routes by URL).
   * @param reportStore - writes each page.
   * @param models - reads the history into the model.
   * @param pages - renders the model's pages.
   */
  constructor(
    private readonly createRunHistoryStore: (
      history: string,
    ) => IRunHistoryStore & IAlertClaimStore,
    private readonly reportStore: IRunReportStore,
    private readonly models: DashboardModelService = new DashboardModelService(),
    private readonly pages: HtmlDashboardService = new HtmlDashboardService(),
  ) {}

  /**
   * Builds and writes the site.
   *
   * @param request - the histories, the output prefix and whether excerpts are shown.
   * @returns the pages planned and written, and the Warnings; never rejects for an unreadable history or an
   *   unwritable page.
   */
  async write(request: IMonitorDashboardRequest): Promise<IMonitorWriteOutcome> {
    const model = await this.models.readModel(request.histories, this.createRunHistoryStore);
    const diagnostics = model.unavailable.map(({ history, problem }) =>
      this.warn(
        historyUnreadableCode,
        `A run history summary could not be read, so its location is shown as unavailable: ${problem}`,
        history,
      ),
    );
    const prefix = request.outputPrefix.replace(trailingSeparator, '');
    const pages = this.pages.render(model, request.includesExcerpts);
    const plannedPaths = pages.map((page) => `${prefix}/${page.path}`);
    const results = await Promise.allSettled(pages.map((page) => this.writePage(prefix, page)));
    const writtenPaths = plannedPaths.filter((_, index) => results[index]?.status === 'fulfilled');
    const reasons = results.flatMap((result) =>
      result.status === 'rejected' ? [describeError(result.reason)] : [],
    );
    if (reasons.length > 0) {
      diagnostics.push(
        this.warn(
          dashboardUnwritableCode,
          `${reasons.length} of ${pages.length} dashboard pages could not be written: ${reasons[0] ?? ''}`,
          request.outputPrefix,
        ),
      );
    }
    return { plannedPaths, writtenPaths, diagnostics, isFailing: reasons.length > 0 };
  }

  /** Writes one page whole under the prefix; rejects with the cause when it cannot. */
  private writePage(prefix: string, page: IDashboardPage): Promise<void> {
    return this.reportStore.write(`${prefix}/${page.path}`, [page.text]);
  }

  /** A Warning located at the history or output it is about. */
  private warn(code: string, message: string, file: string): IDiagnostic {
    return this.diagnostics.build(code, DiagnosticSeverity.warning, message, {
      file,
      line: 1,
      column: 1,
      keyPath: '',
    });
  }
}
