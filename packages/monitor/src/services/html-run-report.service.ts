import {
  htmlCheckStatusMarkClasses,
  htmlDeliveryStatusMarks,
  htmlEmptyCell,
  htmlNotificationStatusMarks,
  htmlReportFooter,
  htmlReportStyle,
  htmlReportTail,
} from '../constants/html-run-report.constant.js';
import { defaultMonitorLocation } from '../constants/monitor-defaults.constant.js';
import { slackFieldTitles, slackNotAvailable } from '../constants/slack-message.constant.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import type { ISlackRunLinks } from '../interfaces/i-slack-run-links.js';
import { HtmlCheckSectionService } from './html-check-section.service.js';
import { HtmlMarkupService } from './html-markup.service.js';
import { countNotRun, describeRunVerdict } from './run-verdict.function.js';
import { SlackCardService } from './slack-card.service.js';

/**
 * Renders the self-contained HTML run report `monitor run` saves for "View full run" (F48, the 2026-12-11 note), in
 * the stainlex theme of the approved run-report mockup (design §4.11, task 1218): one document, no script, no
 * external asset, the website's fonts embedded, inline CSS, LF, light and dark by `prefers-color-scheme`.
 *
 * @remarks
 * Rendered check by check from the run report already in memory, as chunks an `IRunReportStore` streams (M16 design
 * §10): no template engine, no DOM, no second copy of the report. Every value is redacted against the run's set, then
 * HTML-escaped. Deterministic: the same report, transitions and links give the same bytes.
 */
export class HtmlRunReportService {
  constructor(
    private readonly cards: SlackCardService = new SlackCardService(),
    private readonly markup: HtmlMarkupService = new HtmlMarkupService(),
    private readonly checks: HtmlCheckSectionService = new HtmlCheckSectionService(cards, markup),
  ) {}

  /**
   * Renders the report: the header and the run's facts, the check table, one section per check in the report's
   * order, the Slack messages, the diagnostics and the tail.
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
    yield this.renderCheckTable(report, transitionByName, links);
    for (const [offset, check] of report.checks.entries()) {
      yield this.checks.renderCheck(
        check,
        transitionByName.get(check.name),
        offset + 1,
        links.redactionSet,
      );
    }
    yield this.renderNotifications(report, links);
    yield this.renderDeliveries(report, links);
    yield this.renderDiagnostics(report, links);
    yield this.markup.joinLines(['</main>', htmlReportFooter]);
    yield htmlReportTail;
  }

  /** The document head, the header band, the verdict and the run's facts. */
  private renderHeader(report: IMonitorRunReport, links: ISlackRunLinks): string {
    const set = links.redactionSet;
    const label = this.markup.escape(report.label, set);
    return this.markup.joinLines([
      '<!DOCTYPE html>',
      '<html lang="en">',
      '<head>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<meta name="color-scheme" content="light dark">',
      `<title>Monitor run: ${label}</title>`,
      `<style>\n${htmlReportStyle}\n</style>`,
      '</head>',
      '<body>',
      '<a class="skip" href="#main">Skip to content</a>',
      '<header class="top"><div class="wrap">',
      '<p class="brand">stainlex <span>monitor</span></p>',
      `<dl>${this.markup.renderFact('Label', report.label, set)}${this.renderLocation(report, set)}</dl>`,
      '</div></header>',
      '<main id="main" class="wrap">',
      `<h1${report.isFailing ? ' class="failing"' : ''}>${describeRunVerdict(report)}</h1>`,
      `<p class="lede">${this.markup.escape(this.describeCheckCounts(report), set)}</p>`,
      this.renderFacts(report, links),
    ]);
  }

  /** `<p> passed, <f> failed, <s> skipped of <n>`, with `, <r> not run` when the deadline cut checks off. */
  private describeCheckCounts(report: IMonitorRunReport): string {
    const countOf = (status: MonitorCheckStatus): number =>
      report.checks.filter((check) => check.status === status).length;
    const notRun = countNotRun(report);
    const cutOff = notRun === 0 ? '' : `, ${notRun} not run`;
    return `${countOf(MonitorCheckStatus.passed)} passed, ${countOf(MonitorCheckStatus.failed)} failed, ${countOf(MonitorCheckStatus.skipped)} skipped${cutOff} of ${report.checks.length}`;
  }

  /** The run's facts: when, where, against what, and how its checks and messages ended. */
  private renderFacts(report: IMonitorRunReport, links: ISlackRunLinks): string {
    const set = links.redactionSet;
    const sentOf = (status: MonitorNotificationStatus): number =>
      report.notifications.filter((notification) => notification.status === status).length;
    const deliveries = report.deliveries ?? [];
    const deliveredOf = (status: DeliveryStatus): number =>
      deliveries.filter((delivery) => delivery.status === status).length;
    const facts = [
      report.runId === undefined ? '' : this.markup.renderFact('Run', report.runId, set),
      this.renderLocation(report, set),
      this.markup.renderFact('Label', report.label, set),
      this.markup.renderFact('Started', report.startedAt, set),
      this.markup.renderFact('Finished', report.finishedAt, set),
      this.markup.renderFact(slackFieldTitles.runner, links.runnerLabel, set),
      this.markup.renderFact(
        slackFieldTitles.environment,
        links.environmentName ?? slackNotAvailable,
        set,
      ),
      this.markup.renderFact('Checks', this.describeCheckCounts(report), set),
      this.markup.renderFact(
        'Slack messages',
        `${sentOf(MonitorNotificationStatus.sent)} sent, ${sentOf(MonitorNotificationStatus.failed)} failed`,
        set,
      ),
      deliveries.length === 0
        ? ''
        : this.markup.renderFact(
            'Deliveries',
            `${deliveredOf(DeliveryStatus.sent)} sent, ${deliveredOf(DeliveryStatus.failed)} failed`,
            set,
          ),
      this.markup.renderFact('Result', report.isFailing ? 'Failing' : 'Passing', set),
    ];
    return `<dl class="facts">${facts.join('')}</dl>`;
  }

  /**
   * The `Location` fact, only for a location other than `default`, so a one-location report reads as before (the
   * Slack runner label's rule); nothing for a report written before M17, which has no location.
   */
  private renderLocation(report: IMonitorRunReport, redactionSet: IRedactionSet): string {
    const location = report.location ?? defaultMonitorLocation;
    return location === defaultMonitorLocation
      ? ''
      : this.markup.renderFact('Location', location, redactionSet);
  }

  /** The check table: one row per check, linking to its section; nothing when the run selected no check. */
  private renderCheckTable(
    report: IMonitorRunReport,
    transitionByName: ReadonlyMap<string, ICheckTransition>,
    links: ISlackRunLinks,
  ): string {
    if (report.checks.length === 0) {
      return '';
    }
    return this.markup.joinLines([
      '<h2 id="checks">Checks</h2>',
      '<div class="scroll"><table class="tbl stack toc" aria-labelledby="checks"><thead><tr>',
      '<th scope="col">Check</th><th scope="col">Status</th><th scope="col" class="num">Attempts</th>',
      '<th scope="col" class="num">Steps passed</th><th scope="col" class="num">Duration</th></tr></thead><tbody>',
      ...report.checks.map((check, offset) =>
        this.renderCheckRow(check, transitionByName.get(check.name), offset + 1, links),
      ),
      '</tbody></table></div>',
    ]);
  }

  /** One check's row of the check table. */
  private renderCheckRow(
    check: IMonitorCheckResult,
    transition: ICheckTransition | undefined,
    position: number,
    links: ISlackRunLinks,
  ): string {
    const set = links.redactionSet;
    const passed = check.steps.filter((step) => step.status === MonitorStepStatus.passed).length;
    const status = this.markup.renderStatus(
      {
        text: this.cards.describeStatus(check, transition),
        markClass: htmlCheckStatusMarkClasses[check.status],
      },
      set,
    );
    return (
      `<tr><th scope="row"><a href="#${this.checks.sectionId(position)}">${this.markup.escape(check.name, set)}</a></th>` +
      `<td data-label="Status">${status}</td>` +
      `<td class="num" data-label="Attempts">${check.attempts} of ${check.maxAttempts}</td>` +
      `<td class="num" data-label="Steps passed">${passed} of ${check.steps.length}</td>` +
      `<td class="num" data-label="Duration">${Math.round(check.durationMs)} ms</td></tr>`
    );
  }

  /** The run's Slack messages, one row per route; nothing when the run posted none. */
  private renderNotifications(report: IMonitorRunReport, links: ISlackRunLinks): string {
    if (report.notifications.length === 0) {
      return '';
    }
    const set = links.redactionSet;
    return this.markup.joinLines([
      '<h2 id="messages">Slack messages</h2>',
      '<div class="scroll"><table class="tbl stack" aria-labelledby="messages"><thead><tr>',
      '<th scope="col">Webhook</th><th scope="col">Status</th><th scope="col">Reason</th></tr></thead><tbody>',
      ...report.notifications.map(
        (notification) =>
          `<tr><th scope="row"><code>${this.markup.escape(notification.webhook, set)}</code></th>` +
          `<td data-label="Status">${this.markup.renderStatus(htmlNotificationStatusMarks[notification.status], set)}</td>` +
          `<td data-label="Reason">${notification.reason === null ? htmlEmptyCell : this.markup.escape(notification.reason, set)}</td></tr>`,
      ),
      '</tbody></table></div>',
    ]);
  }

  /** Every alert delivery of the run, one row per message of every channel; nothing when the run made none. */
  private renderDeliveries(report: IMonitorRunReport, links: ISlackRunLinks): string {
    const deliveries = report.deliveries ?? [];
    if (deliveries.length === 0) {
      return '';
    }
    const set = links.redactionSet;
    return this.markup.joinLines([
      '<h2 id="deliveries">Deliveries</h2>',
      '<div class="scroll"><table class="tbl stack" aria-labelledby="deliveries"><thead><tr>',
      '<th scope="col">Channel</th><th scope="col">Kind</th><th scope="col">Event</th><th scope="col">Checks</th>',
      '<th scope="col">Status</th><th scope="col">Attempts</th><th scope="col">Reason</th></tr></thead><tbody>',
      ...deliveries.map(
        (delivery) =>
          `<tr><th scope="row"><code>${this.markup.escape(delivery.channel, set)}</code></th>` +
          `<td data-label="Kind">${delivery.kind}</td>` +
          `<td data-label="Event">${delivery.event}</td>` +
          `<td data-label="Checks">${delivery.checks.length === 0 ? htmlEmptyCell : this.markup.escape(delivery.checks.join(', '), set)}</td>` +
          `<td data-label="Status">${this.markup.renderStatus(htmlDeliveryStatusMarks[delivery.status], set)}</td>` +
          `<td class="num" data-label="Attempts">${delivery.attempts}</td>` +
          `<td data-label="Reason">${delivery.reason === null ? htmlEmptyCell : this.markup.escape(delivery.reason, set)}</td></tr>`,
      ),
      '</tbody></table></div>',
    ]);
  }

  /** Every diagnostic the run raised, such as a check file that was not run, or a note that it raised none. */
  private renderDiagnostics(report: IMonitorRunReport, links: ISlackRunLinks): string {
    if (report.diagnostics.length === 0) {
      return this.markup.joinLines(['<h2>Diagnostics</h2>', '<p class="note">None raised.</p>']);
    }
    return this.markup.joinLines([
      '<h2>Diagnostics</h2>',
      '<ul>',
      ...report.diagnostics.map(
        (diagnostic) =>
          `<li>${this.markup.escape(`${diagnostic.code} (${diagnostic.severity}): ${diagnostic.message}`, links.redactionSet)}</li>`,
      ),
      '</ul>',
    ]);
  }
}
