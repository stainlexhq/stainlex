import { dashboardCheckDirectory, dashboardIndexPath } from '../constants/dashboard.constant.js';
import {
  htmlDashboardFooter,
  htmlDashboardNoRunsMark,
  htmlDashboardRedactionSet,
  htmlDashboardStatusMarks,
  htmlDashboardStyle,
} from '../constants/html-dashboard.constant.js';
import { htmlReportTail } from '../constants/html-run-report.constant.js';
import { historyLatencyBucketBoundsMs } from '../constants/run-history.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IDashboardCheck } from '../interfaces/i-dashboard-check.js';
import type { IDashboardCheckLocation } from '../interfaces/i-dashboard-check-location.js';
import type { IDashboardModel } from '../interfaces/i-dashboard-model.js';
import type { IDashboardPage } from '../interfaces/i-dashboard-page.js';
import {
  countNoun,
  joinNames,
  toDashboardTime,
  toLatencyText,
  toUptimeText,
} from './dashboard-text.function.js';
import { HtmlDashboardChartService } from './html-dashboard-chart.service.js';
import { HtmlDashboardCheckService } from './html-dashboard-check.service.js';
import { HtmlMarkupService } from './html-markup.service.js';

/** The last latency bucket bound, which a percentile in the over bucket is past. */
const lastBoundMs = historyLatencyBucketBoundsMs.at(-1) ?? 0;

/** What each legend strip shows, in the order `renderLegendStrips` draws them. */
const legendTexts: readonly string[] = [
  'short mark: passed',
  'full-height mark: failed',
  'hollow mark: skipped',
];

/**
 * Renders the dashboard site from its model (F48 M17, design §4.7 and §4.11, the approved mockups
 * `m17-monitor-ui-mockups-v1`): `index.html`, one row per check, and `checks/<check>.html` per check.
 *
 * @remarks
 * Each page is one self-contained document: the stainlex theme and the page's rules in one inline `<style>`, every
 * value inline, no script, no fetch, no external asset, so it opens from `file://`, a bucket download or any static
 * host. Every value goes through `HtmlMarkupService.escape`. No clock: the same model always renders the same bytes.
 */
export class HtmlDashboardService {
  constructor(
    private readonly markup: HtmlMarkupService = new HtmlMarkupService(),
    private readonly charts: HtmlDashboardChartService = new HtmlDashboardChartService(),
    private readonly checkPages: HtmlDashboardCheckService = new HtmlDashboardCheckService(),
  ) {}

  /**
   * Renders every page.
   *
   * @param model - the dashboard's model.
   * @param includesExcerpts - whether the check pages show response excerpts (`false` under `--no-excerpts`).
   * @returns the index first, then one page per check in the index's order.
   */
  render(model: IDashboardModel, includesExcerpts: boolean): IDashboardPage[] {
    const index: IDashboardPage = {
      path: dashboardIndexPath,
      text: this.renderPage('Monitor dashboard', model, this.renderIndex(model)),
    };
    const updatedAt = model.updatedAt ?? '';
    const checkPages = model.checks.map((check) => ({
      path: `${dashboardCheckDirectory}/${check.name}.html`,
      text: this.renderPage(
        `Monitor dashboard: ${check.name}`,
        model,
        this.checkPages.render(check, updatedAt, includesExcerpts),
      ),
    }));
    return [index, ...checkPages];
  }

  /** One whole page: the head with the style, the header band, the body lines and the footer. */
  private renderPage(title: string, model: IDashboardModel, body: readonly string[]): string {
    return `${this.markup.joinLines([
      '<!DOCTYPE html>',
      '<html lang="en">',
      '<head>',
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '<meta name="color-scheme" content="light dark">',
      `<title>${this.escape(title)}</title>`,
      `<style>\n${htmlDashboardStyle}\n</style>`,
      '</head>',
      '<body>',
      '<a class="skip" href="#main">Skip to content</a>',
      '<header class="top"><div class="wrap">',
      '<p class="brand">stainlex <span>monitor</span></p>',
      this.renderHeaderFacts(model),
      '</div></header>',
      '<main id="main" class="wrap">',
      ...this.renderUnavailable(model),
      ...body,
      '</main>',
      htmlDashboardFooter,
    ])}${htmlReportTail}`;
  }

  /** The header band's facts: the histories read, the locations and when the newest run finished. */
  private renderHeaderFacts(model: IDashboardModel): string {
    const histories = model.histories
      .map((history) => `<code>${this.escape(history)}</code>`)
      .join(', ');
    const unavailable =
      model.unavailable.length === 0 ? [] : [`${model.unavailable.length} unavailable`];
    const locations = [...model.locations, ...unavailable];
    const updated = model.updatedAt === null ? 'never' : toDashboardTime(model.updatedAt);
    return [
      '<dl>',
      `<div><dt>History</dt><dd>${histories}</dd></div>`,
      this.markup.renderFact(
        'Locations',
        locations.length === 0 ? 'none' : locations.join(', '),
        htmlDashboardRedactionSet,
      ),
      this.markup.renderFact('Updated', updated, htmlDashboardRedactionSet),
      '</dl>',
    ].join('');
  }

  /** One notice per summary that could not be read, at the top of every page. */
  private renderUnavailable(model: IDashboardModel): string[] {
    return model.unavailable.map(
      ({ history, problem }) =>
        `<p class="notice">A location summary in <code>${this.escape(history)}</code> could not be read, so that ` +
        `location is shown as unavailable: ${this.escape(problem)}</p>`,
    );
  }

  /** The index's body: the verdict, its lede, the check table and the legend; or that no run is recorded. */
  private renderIndex(model: IDashboardModel): string[] {
    if (model.checks.length === 0) {
      return [
        '<h1>No runs recorded</h1>',
        '<p class="lede">The history holds no run summary yet. Each run given this history records one; write the ' +
          'dashboard again after the first run.</p>',
      ];
    }
    const failingCount = model.checks.filter(({ isFailing }) => isFailing).length;
    const verdict =
      failingCount === 0
        ? '<h1>No check failing</h1>'
        : `<h1 class="failing">${countNoun(failingCount, 'check')} failing</h1>`;
    const everywhere =
      model.locations.length === 1 ? `in ${model.locations[0] ?? ''}` : 'in every location';
    return [
      verdict,
      `<p class="lede">${this.escape(this.describeChecks(model.checks, everywhere))}</p>`,
      '<h2 id="checks-title">Checks</h2>',
      `<p class="note">Status and the last runs per location, newest on the right. Uptime counts every run ${this.escape(everywhere)} by UTC day: 24 h is the newest day of the history, 7 d and 30 d the newest 7 and 30. A skipped run counts against it, as it fails the run; a missed run, which did not run, is not counted.</p>`,
      this.renderCheckTable(model),
      '<ul class="legend note" aria-label="How to read the run strips">',
      ...this.charts
        .renderLegendStrips()
        .map((strip, position) => `<li>${strip} ${legendTexts[position] ?? ''}</li>`),
      '<li>p95 is over the newest day, the latency bucket reached, so it is an upper bound.</li>',
      '</ul>',
    ];
  }

  /** The lede: each failing check and since when, each skipped one, and how many of the others pass. */
  private describeChecks(checks: readonly IDashboardCheck[], everywhere: string): string {
    const sentences: string[] = [];
    let passing = 0;
    for (const check of checks) {
      const failing = check.locations.filter(({ status }) => status === MonitorCheckStatus.failed);
      const skipped = check.locations.filter(({ status }) => status === MonitorCheckStatus.skipped);
      if (failing.length > 0) {
        sentences.push(this.describeFailing(check, failing));
      } else if (skipped.length > 0) {
        sentences.push(this.describeSkipped(check.name, skipped));
      } else {
        passing += 1;
      }
    }
    const others = sentences.length === 0 ? 'All' : 'The other';
    if (passing > 0) {
      sentences.push(
        `${others} ${countNoun(passing, 'check')} ${passing === 1 ? 'passes' : 'pass'} ${everywhere}.`,
      );
    }
    return sentences.join(' ');
  }

  /** `<check> has failed in <locations> since <time>`, and whether an incident is open. */
  private describeFailing(
    check: IDashboardCheck,
    failing: readonly IDashboardCheckLocation[],
  ): string {
    const since = failing.map(({ streakSince }) => streakSince ?? '').sort()[0] ?? '';
    const incident = check.openClaim === null ? '' : ', and an incident is open';
    const names = joinNames(failing.map(({ location }) => location));
    return `${check.name} has failed in ${names} since ${toDashboardTime(since)}${incident}.`;
  }

  /** `<check> was skipped in <location> in the last <n> runs`, the count only for one location skipped more than once. */
  private describeSkipped(name: string, skipped: readonly IDashboardCheckLocation[]): string {
    const [only] = skipped;
    if (skipped.length === 1 && only !== undefined && only.streak > 1) {
      return `${name} was skipped in ${only.location} in the last ${countNoun(only.streak, 'run')}.`;
    }
    return `${name} was skipped in ${joinNames(skipped.map(({ location }) => location))} in its last run.`;
  }

  /** The table of checks: per location the newest status and the strip, the uptimes, p95 and the last failure. */
  private renderCheckTable(model: IDashboardModel): string {
    const locationHeads = model.locations.map(
      (location) => `<th scope="col">${this.escape(location)}</th>`,
    );
    const columns = model.locations.length + 5;
    return [
      '<div class="scroll">',
      '<table class="tbl checks" aria-labelledby="checks-title">',
      `<thead><tr><th scope="col">Check</th>${locationHeads.join('')}`,
      '<th scope="col" class="num">24 h</th><th scope="col" class="num">7 d</th><th scope="col" class="num">30 d</th>' +
        '<th scope="col" class="num">p95</th></tr></thead>',
      ...model.checks.map((check) => this.renderCheckRows(check, columns)),
      '</table>',
      '</div>',
    ].join('\n');
  }

  /** One check's `<tbody>`: its main row and its last-failure row. */
  private renderCheckRows(check: IDashboardCheck, columns: number): string {
    const name = this.escape(check.name);
    const cells = check.locations.map((entry) => {
      const mark =
        entry.status === null ? htmlDashboardNoRunsMark : htmlDashboardStatusMarks[entry.status];
      const strip =
        entry.summary === null ? '' : this.charts.renderStrip(entry.location, entry.summary.recent);
      const label = this.escape(entry.location);
      return `<td class="loc" data-label="${label}">${this.markup.renderStatus(mark, htmlDashboardRedactionSet)}${strip}</td>`;
    });
    const figures = [
      ['24 h', toUptimeText(check.uptime.lastDay), 'up'],
      ['7 d', toUptimeText(check.uptime.lastWeek), 'up'],
      ['30 d', toUptimeText(check.uptime.lastMonth), 'up'],
      ['p95', toLatencyText(check.p95Ms, lastBoundMs), 'p95'],
    ].map(
      ([title = '', value = '', kind = '']) =>
        `<td class="num ${kind}" data-label="${title}">${this.escape(value)}</td>`,
    );
    return (
      `<tbody${check.isFailing ? ' class="failing"' : ''}><tr class="main">` +
      `<th scope="row" class="name"><a href="${dashboardCheckDirectory}/${name}.html">${name}</a></th>` +
      `${cells.join('')}${figures.join('')}</tr>` +
      `<tr class="lf"><td colspan="${columns}">${this.describeLastFailure(check)}</td></tr></tbody>`
    );
  }

  /** The last failure line: when, where and what, and the open incident; or that none is recorded. */
  private describeLastFailure(check: IDashboardCheck): string {
    const incident = check.openClaim === null ? '' : ` Incident open, claim ${check.openClaim}.`;
    if (check.lastFailure === null) {
      return `No failure recorded.${incident}`;
    }
    const { startedAt, location, summary } = check.lastFailure;
    return (
      `Last failure ${this.escape(toDashboardTime(startedAt))} in ${this.escape(location)}: ` +
      `<span>${this.escape(summary)}</span>.${incident}`
    );
  }

  /** Escapes text for an element or a quoted attribute. */
  private escape(text: string): string {
    return this.markup.escape(text, htmlDashboardRedactionSet);
  }
}
