import { htmlEmptyCell } from '../constants/html-run-report.constant.js';
import {
  htmlDashboardDeliveryMarks,
  htmlDashboardNoRunsMark,
  htmlDashboardRedactionSet,
  htmlDashboardStatusMarks,
} from '../constants/html-dashboard.constant.js';
import {
  historyDeliveryKept,
  historyLatencyBucketBoundsMs,
} from '../constants/run-history.constant.js';
import { alertClaimsKept } from '../constants/quorum.constant.js';
import { AlertClaimKind } from '../enums/alert-claim-kind.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IAlertClaim } from '../interfaces/i-alert-claim.js';
import type { IDashboardAlertRun } from '../interfaces/i-dashboard-alert-run.js';
import type { IDashboardCheck } from '../interfaces/i-dashboard-check.js';
import type { IDashboardCheckLocation } from '../interfaces/i-dashboard-check-location.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import type { IRunFailureDetail } from '../interfaces/i-run-failure-detail.js';
import type { IRunHistoryCheckFacts } from '../interfaces/i-run-history-check-facts.js';
import type { IRunHistoryDelivery } from '../interfaces/i-run-history-delivery.js';
import {
  countNoun,
  describeFailingSpan,
  joinNames,
  toDashboardTime,
  toLatencyText,
  toUptimeText,
} from './dashboard-text.function.js';
import { HtmlDashboardChartService } from './html-dashboard-chart.service.js';
import { HtmlMarkupService } from './html-markup.service.js';

/** One UTC day in milliseconds. */
const dayMs = 86_400_000;

/** The last latency bucket bound, which a percentile in the over bucket is past. */
const lastBoundMs = historyLatencyBucketBoundsMs.at(-1) ?? 0;

/** Orders UTC days newest first; `0` for the same day, so equal days keep their order. */
function compareDatesNewestFirst(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  return left > right ? -1 : 1;
}

/** How many trailing characters of a run id the failure list shows, enough to tell runs apart. */
const shownRunIdLength = 8;

/**
 * Renders the body of one check's page (F48 M17, design §4.7, the approved check-page mockup): the open incident,
 * status and uptime per location, daily bars, the p95 trend and the newest failures with step, assertion and excerpt.
 *
 * @remarks
 * The lede and the File, Schedule and Alerts facts come from the newest summary's copy of the check file's (ruling
 * R35), and are left out when the history holds none. The deliveries of each alerting run come from the summaries'
 * kept deliveries (ruling R29).
 */
export class HtmlDashboardCheckService {
  constructor(
    private readonly markup: HtmlMarkupService = new HtmlMarkupService(),
    private readonly charts: HtmlDashboardChartService = new HtmlDashboardChartService(),
  ) {}

  /**
   * The lines of the check page's `<main>`.
   *
   * @param check - the check, merged over every location.
   * @param updatedAt - the newest summary's `updatedAt`: the last day shown.
   * @param includesExcerpts - whether the failures show their response excerpts.
   * @returns the lines, each escaped.
   */
  render(check: IDashboardCheck, updatedAt: string, includesExcerpts: boolean): string[] {
    const dates = this.listDates(check.locations, updatedAt);
    return [
      '<nav class="crumb" aria-label="Breadcrumb"><a href="../index.html">All checks</a></nav>',
      `<h1>${this.escape(check.name)}</h1>`,
      ...this.renderFacts(check.facts),
      ...this.renderIncident(check),
      ...this.renderClaims(check.claims),
      '<h2 id="now">Now</h2>',
      this.renderNowTable(check.locations),
      '<p class="note">Uptime counts every run by UTC day: 24 h is the newest day of the history, 7 d and 30 d the ' +
        'newest 7 and 30. A skipped run counts against it; a missed run, which did not run, is not counted. p50 and ' +
        'p95 are over the newest day, the latency bucket reached, so each is an upper bound.</p>',
      `<h2>Daily results, last ${dates.length} days</h2>`,
      '<p class="note">One bar per day. The red top is the share of runs that failed, drawn at least a quarter high ' +
        'so a single failure shows; a ring under a bar marks missed runs.</p>',
      this.charts.renderDailyBars(
        check.locations.map(({ location, summary }) => ({
          label: location,
          days: summary?.days ?? [],
        })),
        dates,
      ),
      '<h3>Days with failures or missed runs</h3>',
      this.renderDayList(check.locations, dates),
      '<h2>Latency, p95 per day</h2>',
      this.charts.renderLatencyChart(check.locations, dates),
      '<h2 id="fails">Failures</h2>',
      ...this.renderFailures(check.failures, includesExcerpts),
      ...this.renderAlertRuns(check.alertRuns),
    ];
  }

  /**
   * "Incidents across locations": the newest quorum claims (design 2 §7.5), one row per change, newest first: what it
   * was, the location that sent it and when; nothing with no quorum or when the claims cannot be read.
   */
  private renderClaims(claims: readonly IAlertClaim[]): string[] {
    if (claims.length === 0) {
      return [];
    }
    const rows = claims.map(({ seq, kind, location, claimedAt }) => {
      const change = kind === AlertClaimKind.open ? 'Opened' : 'Resolved';
      return (
        `<tr><th scope="row">${change}</th><td>${this.escape(location)}</td>` +
        `<td>${this.escape(toDashboardTime(claimedAt))}</td><td class="num">${seq}</td></tr>`
      );
    });
    return [
      '<h2>Incidents across locations</h2>',
      `<p class="note">Each change the quorum claimed: the location that sent it, and when. The newest ${alertClaimsKept} are kept.</p>`,
      '<div class="scroll"><table class="tbl"><caption class="vh">Changes claimed across locations</caption>',
      '<thead><tr><th scope="col">Change</th><th scope="col">Sent by</th><th scope="col">When</th>',
      `<th scope="col" class="num">Claim</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`,
    ];
  }

  /**
   * "Alerts sent": one table per alerting run, newest first, from the deliveries the summaries keep (ruling R29);
   * nothing when they keep none, as a summary written before deliveries were kept.
   */
  private renderAlertRuns(alertRuns: readonly IDashboardAlertRun[]): string[] {
    if (alertRuns.length === 0) {
      return [];
    }
    const sections = alertRuns.map((run) => {
      const runId = this.escape(run.runId);
      const rows = run.deliveries.map((delivery) => this.renderDeliveryRow(delivery));
      return [
        `<h3>${this.escape(`${toDashboardTime(run.startedAt)}, ${run.location}`)}, run <code>${runId}</code></h3>`,
        `<div class="scroll"><table class="tbl stack"><caption class="vh">Deliveries of run ${runId}</caption>`,
        '<thead><tr><th scope="col">Channel</th><th scope="col">Kind</th><th scope="col">Event</th>',
        '<th scope="col">Status</th><th scope="col" class="num">Attempts</th><th scope="col" class="num">HTTP</th>',
        `<th scope="col">Reason</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`,
      ].join('');
    });
    return [
      '<h2>Alerts sent</h2>',
      `<p class="note">The deliveries of each run that alerted: the newest ${historyDeliveryKept} kept per location.</p>`,
      `<div class="deliv">${sections.join('\n')}</div>`,
    ];
  }

  /** One delivery's row: channel, kind, event, status, attempts, HTTP status and reason. */
  private renderDeliveryRow(delivery: IRunHistoryDelivery): string {
    const mark = htmlDashboardDeliveryMarks[delivery.status];
    const claimed = delivery.claimedBy === null ? null : `claimed by ${delivery.claimedBy}`;
    const reason = delivery.reason ?? claimed;
    const cells = [
      ['Kind', this.escape(delivery.kind)],
      ['Event', this.escape(delivery.event)],
      ['Status', this.markup.renderStatus(mark, htmlDashboardRedactionSet)],
      ['Attempts', String(delivery.attempts), 'num'],
      ['HTTP', delivery.httpStatus === null ? htmlEmptyCell : String(delivery.httpStatus), 'num'],
      ['Reason', reason === null ? htmlEmptyCell : this.escape(reason)],
    ].map(
      ([title = '', value = '', kind = '']) =>
        `<td${kind === '' ? '' : ` class="${kind}"`} data-label="${title}">${value}</td>`,
    );
    return `<tr><th scope="row">${this.escape(delivery.channel)}</th>${cells.join('')}</tr>`;
  }

  /** The check's description as the lede, then its File, Schedule and Alerts as facts; each only when recorded. */
  private renderFacts({ file, description, schedule, alerts }: IRunHistoryCheckFacts): string[] {
    const render = (title: string, value: string): string =>
      this.markup.renderFact(title, value, htmlDashboardRedactionSet);
    const facts = [
      ...(file === undefined
        ? []
        : [`<div><dt>File</dt><dd><code>${this.escape(file)}</code></dd></div>`]),
      ...(schedule === undefined ? [] : [render('Schedule', schedule)]),
      ...(alerts === undefined
        ? []
        : [render('Alerts', alerts.length === 0 ? 'none' : alerts.join(', '))]),
    ];
    return [
      ...(description === undefined ? [] : [`<p class="lede">${this.escape(description)}</p>`]),
      ...(facts.length === 0 ? [] : [`<dl class="facts">${facts.join('')}</dl>`]),
    ];
  }

  /** The open incident's box, when a location's summary holds an open quorum claim. */
  private renderIncident(check: IDashboardCheck): string[] {
    if (check.openClaim === null) {
      return [];
    }
    const failing = check.locations.filter(({ status }) => status === MonitorCheckStatus.failed);
    const names = joinNames(failing.map(({ location }) => location));
    const where =
      failing.length === 0 ? '' : ` Failing in ${names} ${describeFailingSpan(failing)}.`;
    return [
      `<p class="incident"><strong>Incident open</strong>, claim ${check.openClaim}.${this.escape(where)}</p>`,
    ];
  }

  /** Status, uptime and the newest day's p50 and p95 at each location. */
  private renderNowTable(locations: readonly IDashboardCheckLocation[]): string {
    const rows = locations.map((entry) => {
      const mark =
        entry.status === null ? htmlDashboardNoRunsMark : htmlDashboardStatusMarks[entry.status];
      const cells = [
        ['Uptime 24 h', toUptimeText(entry.uptime.lastDay)],
        ['7 d', toUptimeText(entry.uptime.lastWeek)],
        ['30 d', toUptimeText(entry.uptime.lastMonth)],
        ['p50', toLatencyText(entry.p50Ms, lastBoundMs)],
        ['p95', toLatencyText(entry.p95Ms, lastBoundMs)],
      ].map(
        ([title = '', value = '']) =>
          `<td class="num" data-label="${title}">${this.escape(value)}</td>`,
      );
      return (
        `<tr><th scope="row">${this.escape(entry.location)}</th>` +
        `<td data-label="Status">${this.markup.renderStatus(mark, htmlDashboardRedactionSet)}</td>${cells.join('')}</tr>`
      );
    });
    return [
      '<div class="scroll"><table class="tbl stack" aria-labelledby="now">',
      '<thead><tr><th scope="col">Location</th><th scope="col">Status</th><th scope="col" class="num">Uptime 24 h</th>',
      '<th scope="col" class="num">7 d</th><th scope="col" class="num">30 d</th><th scope="col" class="num">p50</th>',
      '<th scope="col" class="num">p95</th></tr></thead>',
      `<tbody>${rows.join('')}</tbody></table></div>`,
    ].join('\n');
  }

  /** The days with failures or missed runs as text, newest first, so no chart is the only record of them. */
  private renderDayList(
    locations: readonly IDashboardCheckLocation[],
    dates: readonly string[],
  ): string {
    const shown = new Set(dates);
    const items = locations
      .flatMap(({ location, summary }) =>
        (summary?.days ?? [])
          .filter((day) => shown.has(day.date) && (day.failures > 0 || day.missedRuns > 0))
          .map((day) => {
            const parts: string[] = [];
            if (day.failures > 0) {
              parts.push(`${day.failures} of ${countNoun(day.runs, 'run')} failed`);
            }
            if (day.missedRuns > 0) {
              parts.push(`${countNoun(day.missedRuns, 'run')} missed`);
            }
            return { date: day.date, text: `${location}: ${parts.join(', ')}` };
          }),
      )
      .sort((left, right) => compareDatesNewestFirst(left.date, right.date));
    if (items.length === 0) {
      return '<p class="note">None in these days.</p>';
    }
    const lines = items.map(
      ({ date, text }) => `<li><time>${date}</time>, ${this.escape(text)}</li>`,
    );
    return `<ul class="note">${lines.join('')}</ul>`;
  }

  /** The newest failure details: when, where, which run and step, the failed assertion and its actual value. */
  private renderFailures(
    failures: readonly IRunFailureDetail[],
    includesExcerpts: boolean,
  ): string[] {
    if (failures.length === 0) {
      return ['<p class="note">No failure detail is kept for this check.</p>'];
    }
    const rows = failures.map((detail) => this.renderFailureRows(detail, includesExcerpts));
    return [
      `<p class="note">Newest first: the newest ${failures.length} failure details kept in the history.</p>`,
      '<div class="scroll"><table class="tbl stack fails" aria-labelledby="fails">',
      '<thead><tr><th scope="col">Started (UTC)</th><th scope="col">Location</th><th scope="col">Run</th>',
      '<th scope="col">Step</th><th scope="col">Assertion</th><th scope="col">Actual</th></tr></thead>',
      `<tbody>${rows.join('')}</tbody></table></div>`,
    ];
  }

  /** One failure's row, and a row with its response excerpt when it has one and excerpts are shown. */
  private renderFailureRows(detail: IRunFailureDetail, includesExcerpts: boolean): string {
    const step = detail.check.steps.find(({ status }) => status === MonitorStepStatus.failed);
    if (step === undefined) {
      return this.renderFailureRow(detail, htmlEmptyCell, '', htmlEmptyCell);
    }
    const assertion = step.assertions.find(({ status }) => status === MonitorStepStatus.failed);
    const what = assertion?.description ?? step.failure?.reason ?? '';
    const actualCell =
      assertion === undefined ? htmlEmptyCell : `<code>${this.escape(assertion.actual)}</code>`;
    const stepCell = this.escape(`${step.index}, ${step.label}`);
    return `${this.renderFailureRow(detail, stepCell, what, actualCell)}${this.renderExcerptRow(step, includesExcerpts)}`;
  }

  /** The failed step's response excerpt as a folded row; nothing without one or under `--no-excerpts`. */
  private renderExcerptRow(step: IMonitorStepResult, includesExcerpts: boolean): string {
    const excerpt = step.response?.excerpt ?? '';
    if (!includesExcerpts || excerpt === '') {
      return '';
    }
    return (
      '<tr class="ex"><td colspan="6"><details><summary>Response excerpt</summary>' +
      `<pre>${this.escape(excerpt)}</pre></details></td></tr>`
    );
  }

  /**
   * One failure's row.
   *
   * @param detail - the failure detail.
   * @param stepCell - the failed step's index and label, escaped, or an empty cell.
   * @param what - the failed assertion, or the step's failure reason, unescaped.
   * @param actualCell - the assertion's actual value, escaped, or an empty cell.
   */
  private renderFailureRow(
    detail: IRunFailureDetail,
    stepCell: string,
    what: string,
    actualCell: string,
  ): string {
    const runId = this.escape(detail.runId);
    const shownRunId = this.escape(detail.runId.slice(-shownRunIdLength));
    return (
      `<tr><td data-label="Started (UTC)">${this.escape(toDashboardTime(detail.startedAt).slice(0, 16))}</td>` +
      `<td data-label="Location">${this.escape(detail.location)}</td>` +
      `<td data-label="Run"><code title="${runId}">…${shownRunId}</code></td>` +
      `<td data-label="Step">${stepCell}</td>` +
      `<td class="wrap-ok" data-label="Assertion"><code>${this.escape(what)}</code></td>` +
      `<td class="act" data-label="Actual">${actualCell}</td></tr>`
    );
  }

  /** The UTC days shown, oldest first: from the oldest day any location keeps to the newest summary's day. */
  private listDates(locations: readonly IDashboardCheckLocation[], updatedAt: string): string[] {
    const newest = updatedAt.slice(0, 10);
    const oldest = locations
      .flatMap(({ summary }) => (summary?.days ?? []).map(({ date }) => date))
      .reduce((first, date) => (date < first ? date : first), newest);
    const count = Math.round((Date.parse(newest) - Date.parse(oldest)) / dayMs) + 1;
    return Array.from({ length: count }, (_, offset) =>
      new Date(Date.parse(oldest) + offset * dayMs).toISOString().slice(0, 10),
    );
  }

  /** Escapes text for an element or a quoted attribute. */
  private escape(text: string): string {
    return this.markup.escape(text, htmlDashboardRedactionSet);
  }
}
