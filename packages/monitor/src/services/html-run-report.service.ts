import {
  htmlEntities,
  htmlReportStyle,
  htmlReportTail,
} from '../constants/html-run-report.constant.js';
import { matchesSchemaDescription } from '../constants/monitor-defaults.constant.js';
import { slackFieldTitles, slackNotAvailable } from '../constants/slack-message.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IMonitorAssertionResult } from '../interfaces/i-monitor-assertion-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import { describeSkippedBlocks } from './condition-skip-text.function.js';
import type { ISlackRunLinks } from '../interfaces/i-slack-run-links.js';
import { SecretRedactionService } from './secret-redaction.service.js';
import { SlackCardService } from './slack-card.service.js';

/** The pattern of every character {@link htmlEntities} replaces. */
const htmlSpecialCharacters = /[&<>"']/g;

/**
 * Renders the self-contained HTML run report `monitor run` saves for "View full run" (F48, the 2026-12-11 note):
 * one document, no script, no external asset, inline CSS, LF.
 *
 * @remarks
 * Rendered check by check from the run report already in memory, as chunks an `IRunReportStore` streams (M16 design
 * §10): no template engine, no DOM, no second copy of the report. Every value is redacted against the run's set, then HTML-escaped.
 * Deterministic: the same report, transitions and links give the same bytes.
 */
export class HtmlRunReportService {
  constructor(
    private readonly cards: SlackCardService = new SlackCardService(),
    private readonly redactor: SecretRedactionService = new SecretRedactionService(),
  ) {}

  /**
   * Renders the report: the header, one chunk per check in the report's order, the diagnostics and the tail.
   *
   * @param report - the run report, already redacted.
   * @param transitions - what changed for each check, for the `Recovered (after <k> failed runs)` status.
   * @param links - the runner, the environment and the redaction set.
   * @returns the document's chunks, rendered as they are read; an `IRunReportStore` writes them.
   */
  *render(
    report: IMonitorRunReport,
    transitions: readonly ICheckTransition[],
    links: ISlackRunLinks,
  ): Iterable<string> {
    yield this.renderHeader(report, links);
    const transitionByName = new Map(
      transitions.map((transition) => [transition.checkName, transition]),
    );
    for (const check of report.checks) {
      yield this.renderCheck(check, transitionByName.get(check.name), report.label, links);
    }
    yield this.renderDiagnostics(report, links);
    yield htmlReportTail;
  }

  /** The document head, the label, the run's time from `IClock`, the runner and the totals. */
  private renderHeader(report: IMonitorRunReport, links: ISlackRunLinks): string {
    const countOf = (status: MonitorCheckStatus): number =>
      report.checks.filter((check) => check.status === status).length;
    const sentOf = (status: MonitorNotificationStatus): number =>
      report.notifications.filter((notification) => notification.status === status).length;
    const label = this.escape(report.label, links);
    return this.joinLines([
      '<!DOCTYPE html>',
      '<html lang="en">',
      '<head>',
      '<meta charset="utf-8">',
      `<title>Monitor run: ${label}</title>`,
      `<style>${htmlReportStyle}</style>`,
      '</head>',
      '<body>',
      `<h1>Monitor run: ${label}</h1>`,
      '<dl>',
      this.renderField('Started', report.startedAt, links),
      this.renderField('Finished', report.finishedAt, links),
      this.renderField(slackFieldTitles.runner, links.runnerLabel, links),
      this.renderField(
        slackFieldTitles.environment,
        links.environmentName ?? slackNotAvailable,
        links,
      ),
      this.renderField(
        'Checks',
        `${countOf(MonitorCheckStatus.passed)} passed, ${countOf(MonitorCheckStatus.failed)} failed, ${countOf(MonitorCheckStatus.skipped)} skipped of ${report.checks.length}`,
        links,
      ),
      this.renderField(
        'Slack messages',
        `${sentOf(MonitorNotificationStatus.sent)} sent, ${sentOf(MonitorNotificationStatus.failed)} failed`,
        links,
      ),
      this.renderField('Result', report.isFailing ? 'Failing' : 'Passing', links),
      '</dl>',
    ]);
  }

  /**
   * One check: its card fields, a line per condition block that did not hold (M17), a row per step, and the detail of
   * each failed or logging step.
   */
  private renderCheck(
    check: IMonitorCheckResult,
    transition: ICheckTransition | undefined,
    label: string,
    links: ISlackRunLinks,
  ): string {
    const counts = this.cards.countSteps(check.steps);
    const state = this.cards.isFailed(check) ? 'failed' : 'passed';
    return this.joinLines([
      `<section class="check ${state}">`,
      `<h2>${this.escape(`${label}: ${check.name}`, links)}</h2>`,
      `<p>${this.escape(check.file, links)} · attempt ${check.attempts} of ${check.maxAttempts} · ${Math.round(check.durationMs)} ms</p>`,
      ...this.renderOverlap(check, links),
      ...describeSkippedBlocks(check.steps).map((line) => `<p>${this.escape(line, links)}</p>`),
      '<dl>',
      this.renderField(
        slackFieldTitles.status,
        this.cards.describeStatus(check, transition),
        links,
      ),
      this.renderField(slackFieldTitles.requests, String(counts.requestsExecuted), links),
      this.renderField(
        slackFieldTitles.assertions,
        `${counts.assertionsPassed} of ${counts.assertionsEvaluated}`,
        links,
      ),
      this.renderField(
        slackFieldTitles.scripts,
        `${counts.scriptsPassed} of ${counts.scriptsRun}`,
        links,
      ),
      this.renderField(slackFieldTitles.responseTime, String(counts.totalResponseMs), links),
      this.renderField(
        slackFieldTitles.schemaChecks,
        `${counts.schemaChecksPassed} of ${counts.schemaChecksEvaluated}`,
        links,
      ),
      '</dl>',
      '<table>',
      '<thead><tr><th>Step</th><th>Status</th><th>Time (ms)</th><th>Label</th></tr></thead>',
      '<tbody>',
      ...check.steps.map((step) => this.renderStepRow(step, links)),
      '</tbody>',
      '</table>',
      ...check.steps.flatMap((step) => this.renderStepDetail(step, links)),
      '</section>',
    ]);
  }

  /** The check's skipped scheduled runs (design §8.3), as one paragraph; nothing when it skipped none. */
  private renderOverlap(check: IMonitorCheckResult, links: ISlackRunLinks): string[] {
    const overlap = this.cards.describeOverlap(check);
    return overlap === null ? [] : [`<p>${this.escape(`This check ${overlap}.`, links)}</p>`];
  }

  /** One step's row: index, status, response time and label. */
  private renderStepRow(step: IMonitorStepResult, links: ISlackRunLinks): string {
    const timeMs = step.response === null ? slackNotAvailable : String(step.response.timeMs);
    return `<tr><td>${step.index}</td><td>${step.status}</td><td>${timeMs}</td><td>${this.escape(step.label, links)}</td></tr>`;
  }

  /**
   * A failed step's failure, failed assertions (expected and got), response and excerpt, and any step's log lines;
   * nothing for a passed step that logged nothing.
   */
  private renderStepDetail(step: IMonitorStepResult, links: ISlackRunLinks): string[] {
    const isFailed = step.status === MonitorStepStatus.failed;
    if (!isFailed && step.logLines.length === 0) {
      return [];
    }
    const failedAssertions = step.assertions.filter(
      (assertion) => assertion.status === MonitorStepStatus.failed,
    );
    const lines = [`<h3>Step ${step.index}: ${this.escape(step.label, links)}</h3>`];
    if (step.failure !== null) {
      lines.push(`<p>${step.failure.kind}: ${this.escape(step.failure.reason, links)}</p>`);
    }
    if (failedAssertions.length > 0) {
      lines.push(
        '<ul>',
        ...failedAssertions.map((assertion) => this.renderFailedAssertion(assertion, links)),
        '</ul>',
      );
    }
    if (isFailed && step.response !== null) {
      lines.push(
        `<p>Response: ${step.response.status} in ${step.response.timeMs} ms</p>`,
        `<pre>${this.escape(step.response.excerpt, links)}</pre>`,
      );
    }
    if (step.logLines.length > 0) {
      lines.push(`<pre>${this.escape(step.logLines.join('\n'), links)}</pre>`);
    }
    return lines;
  }

  /**
   * One failed assertion as a list item, escaped and redacted: the description and what it expected and got, or, for
   * `matchesSchema`, the description and its schema error alone (D-12, as `describeAssertionFailure` prints it).
   */
  private renderFailedAssertion(assertion: IMonitorAssertionResult, links: ISlackRunLinks): string {
    const description = this.escape(assertion.description, links);
    const actual = this.escape(assertion.actual, links);
    return assertion.description === matchesSchemaDescription
      ? `<li><code>${description}</code>: ${actual}</li>`
      : `<li><code>${description}</code>: expected <code>${this.escape(assertion.expected, links)}</code>, got <code>${actual}</code></li>`;
  }

  /** Every diagnostic the run raised, such as a check file that was not run; nothing when there is none. */
  private renderDiagnostics(report: IMonitorRunReport, links: ISlackRunLinks): string {
    if (report.diagnostics.length === 0) {
      return '';
    }
    return this.joinLines([
      '<h2>Diagnostics</h2>',
      '<ul>',
      ...report.diagnostics.map(
        (diagnostic) =>
          `<li>${this.escape(`${diagnostic.code} (${diagnostic.severity}): ${diagnostic.message}`, links)}</li>`,
      ),
      '</ul>',
    ]);
  }

  /** One `<dt>`/`<dd>` pair. */
  private renderField(title: string, value: string, links: ISlackRunLinks): string {
    return `<dt>${this.escape(title, links)}</dt><dd>${this.escape(value, links)}</dd>`;
  }

  /** The text with the run's secrets removed, then HTML-escaped. */
  private escape(text: string, links: ISlackRunLinks): string {
    return this.redactor
      .redact(text, links.redactionSet)
      .replace(htmlSpecialCharacters, (character) => htmlEntities.get(character) ?? character);
  }

  /** The lines, each ended by LF. */
  private joinLines(lines: readonly string[]): string {
    return `${lines.join('\n')}\n`;
  }
}
