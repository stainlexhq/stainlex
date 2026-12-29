import { DiagnosticJsonService } from '@stainlex/diagnostics';
import {
  type IMonitorCheckResult,
  type IMonitorRunReport,
  countNotRun,
  describeAssertionFailure,
  describeRunVerdict,
  type IMonitorStepResult,
  JunitReportService,
  DeliveryStatus,
  HeartbeatStatus,
  type IHeartbeatResult,
  MonitorCheckStatus,
  MonitorNotificationStatus,
  MonitorStepStatus,
} from '@stainlex/monitor';

import { OutputFormat } from '../enums/output-format.enum.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';
import type { IDiagnosticDisplay } from '../interfaces/i-diagnostic-display.js';

/** The most failed assertions a failed check lists (appendix B.2). */
const maxFailedAssertions = 5;

/** Each check status's word at the start of its `pretty` line. */
const statusWords: Readonly<Record<MonitorCheckStatus, string>> = {
  [MonitorCheckStatus.passed]: 'PASS',
  [MonitorCheckStatus.failed]: 'FAIL',
  [MonitorCheckStatus.skipped]: 'SKIP',
  [MonitorCheckStatus.notRun]: 'NOT RUN',
};

/**
 * Prints a `monitor run` report (F48, design §3.4), through the one reporter that writes to stdout and stderr.
 *
 * @remarks
 * `json` prints the report as one JSON document, the one `monitor explain` reads; `pretty` prints one line per check,
 * appendix B.2's lines for each failed check, the diagnostics and a summary. `junit` prints JUnit XML (appendix C.3). The
 * report's strings are already redacted.
 */
export class MonitorRunReporterService {
  private readonly diagnosticJsonService = new DiagnosticJsonService();
  private readonly junitReportService = new JunitReportService();

  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Prints one run's report.
   *
   * @param report - what the run found.
   * @param format - `--format`.
   * @param display - `--debug` and `--verbose`: each diagnostic's `detail`, and every Note rather than one line per Note code.
   */
  reportRun(report: IMonitorRunReport, format: OutputFormat, display: IDiagnosticDisplay): void {
    this.reportFailedDeliveries(report);
    this.reportHeartbeatFailure(report.heartbeat);
    if (format === OutputFormat.json) {
      this.diagnosticsReporterService.writeOut(
        `${JSON.stringify(this.toDocument(report), null, 2)}\n`,
      );
      return;
    }
    if (format === OutputFormat.junit) {
      this.diagnosticsReporterService.writeOut(this.junitReportService.toJunit(report));
      return;
    }
    if (format !== OutputFormat.pretty) {
      return;
    }
    const lines = [
      ...report.checks.flatMap((check) => this.renderCheck(check)),
      ...this.diagnosticsReporterService.renderDiagnostics(report.diagnostics, display),
      this.renderSummary(report),
    ];
    this.diagnosticsReporterService.writeOut(`${lines.join('\n')}\n`);
  }

  /**
   * Prints one run as a single line, for the daemon's stream of runs (task 944).
   *
   * @param report - what the run found.
   * @param format - `--format`: `jsonl` prints the report as one compact JSON line; any other format prints the
   *   `pretty` summary line.
   */
  reportRunLine(report: IMonitorRunReport, format: OutputFormat): void {
    this.reportFailedDeliveries(report);
    this.reportHeartbeatFailure(report.heartbeat);
    const line =
      format === OutputFormat.jsonl
        ? JSON.stringify(this.toDocument(report))
        : `${report.finishedAt} ${this.renderSummary(report)}`;
    this.diagnosticsReporterService.writeOut(`${line}\n`);
  }

  /**
   * Writes one stderr line per alert delivery that failed, whatever `--format` (M17 design §5.8): an anomaly, so it
   * reaches Cloud Logging and Lambda logs. The reason is the channel's, already redacted.
   *
   * @param report - what the run found.
   */
  reportFailedDeliveries(report: IMonitorRunReport): void {
    for (const delivery of report.deliveries ?? []) {
      if (delivery.status === DeliveryStatus.failed) {
        this.diagnosticsReporterService.writeErr(
          `error: delivery failed: channel ${delivery.channel}, kind ${delivery.kind}, status ${delivery.status}, reason: ${delivery.reason ?? 'not delivered'}
`,
        );
      }
    }
  }

  /**
   * Writes one stderr line for a heartbeat ping that failed, whatever `--format` (M17 design 2 §6.3): its
   * `{{env.NAME}}` reference and its redacted reason, never the URL. Nothing for a heartbeat that was pinged, not
   * configured or not set.
   *
   * @param heartbeat - the run's or the quiet daemon pass's heartbeat outcome.
   */
  reportHeartbeatFailure(heartbeat: IHeartbeatResult | null | undefined): void {
    if (heartbeat?.status === HeartbeatStatus.failed) {
      this.diagnosticsReporterService.writeErr(
        `warning: heartbeat failed: url ${heartbeat.url}, reason: ${heartbeat.reason ?? 'not pinged'}
`,
      );
    }
  }

  /**
   * Prints a failed pass of the daemon to stderr, as one line, whatever `--format`; stdout keeps one line per run.
   *
   * @param message - what failed, already redacted.
   */
  reportPassFailure(message: string): void {
    this.diagnosticsReporterService.writeErr(`error: ${message}
`);
  }

  /** The report with its diagnostics in F4's key order. */
  private toDocument(report: IMonitorRunReport): IMonitorRunReport {
    return {
      ...report,
      diagnostics: this.diagnosticJsonService.toOrderedDiagnostics(report.diagnostics),
    };
  }

  /** `PASS <check> (<ms> ms)`, then appendix B.2's lines when the check failed at a step. */
  private renderCheck(check: IMonitorCheckResult): string[] {
    const notes = [
      check.recovered ? 'recovered' : '',
      check.missedRuns > 0 ? `about ${check.missedRuns} runs missed` : '',
    ].filter((note) => note !== '');
    const suffix = notes.length === 0 ? '' : `, ${notes.join(', ')}`;
    const line = `${statusWords[check.status]} ${check.name} (${Math.round(check.durationMs)} ms${suffix})`;
    const failedStep = check.steps.find((step) => step.status === MonitorStepStatus.failed);
    return failedStep === undefined ? [line] : [line, ...this.renderFailure(check, failedStep)];
  }

  /** Appendix B.2 in plain text: the step, each failed assertion or the failure, the response and its excerpt. */
  private renderFailure(check: IMonitorCheckResult, step: IMonitorStepResult): string[] {
    const failedAssertions = step.assertions
      .filter((assertion) => assertion.status === MonitorStepStatus.failed)
      .slice(0, maxFailedAssertions);
    const bullets = failedAssertions.map((assertion) => `• ${describeAssertionFailure(assertion)}`);
    if (bullets.length === 0 && step.failure !== null) {
      bullets.push(`• ${step.failure.kind}: ${step.failure.reason}`);
    }
    const response =
      step.response === null
        ? []
        : [
            `• Response: ${step.response.status} in ${step.response.timeMs} ms`,
            ...this.indentExcerpt(step.response.excerpt),
          ];
    return [
      `${check.name} failed at step ${step.index} of ${check.steps.length}: ${step.label} (attempt ${check.attempts} of ${check.maxAttempts})`,
      ...bullets,
      ...response,
    ].map((text) => `  ${text}`);
  }

  /** The excerpt's lines, indented under the response line; nothing for an empty excerpt. */
  private indentExcerpt(excerpt: string): string[] {
    return excerpt === '' ? [] : excerpt.split('\n').map((text) => `  ${text}`);
  }

  /**
   * `<p> of <n> checks passed, <f> failed, <s> skipped; Slack: <x> sent, <y> failed`, with `, <r> not run` after the
   * skipped and the run's verdict before it all when a deadline cut checks off.
   */
  private renderSummary(report: IMonitorRunReport): string {
    const countOf = (status: MonitorCheckStatus): number =>
      report.checks.filter((check) => check.status === status).length;
    const sentOf = (status: MonitorNotificationStatus): number =>
      report.notifications.filter((notification) => notification.status === status).length;
    const notRun = countNotRun(report);
    const verdict = notRun === 0 ? '' : `${describeRunVerdict(report)}: `;
    const cutOff = notRun === 0 ? '' : `, ${notRun} not run`;
    return `${verdict}${countOf(MonitorCheckStatus.passed)} of ${report.checks.length} checks passed, ${countOf(MonitorCheckStatus.failed)} failed, ${countOf(MonitorCheckStatus.skipped)} skipped${cutOff}; Slack: ${sentOf(MonitorNotificationStatus.sent)} sent, ${sentOf(MonitorNotificationStatus.failed)} failed`;
  }
}
