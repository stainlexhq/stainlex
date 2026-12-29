import {
  htmlDashboardLineClasses,
  htmlDashboardLineNames,
  htmlDashboardRedactionSet,
} from '../constants/html-dashboard.constant.js';
import { historyLatencyBucketBoundsMs } from '../constants/run-history.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IChartBar } from '../interfaces/i-chart-bar.js';
import type { IDashboardCheckLocation } from '../interfaces/i-dashboard-check-location.js';
import type { IRunHistoryDay } from '../interfaces/i-run-history-day.js';
import type { IRunHistoryResult } from '../interfaces/i-run-history-result.js';
import { countNoun, toLatencyText } from './dashboard-text.function.js';
import { HtmlMarkupService } from './html-markup.service.js';
import { RunHistorySummaryService } from './run-history-summary.service.js';

/** The strip's step per run and the chart's step per day, in their viewBox units. */
const stripStep = 4;
const chartDayWidth = 10;

/** The last latency bucket bound; a p95 over it reads as the bucket index after it. */
const lastBoundMs = historyLatencyBucketBoundsMs.at(-1) ?? 0;

/**
 * Draws the dashboard's charts as inline SVG and HTML (F48 M17, design §4.7, the approved mockups): the run strip of
 * the index, the daily bars and the p95 trend of a check page.
 *
 * @remarks
 * No script and no external asset. Every chart has a text alternative, and a strip reads in greyscale: a failed run is
 * a full-height mark, a passed run a short one, a skipped run a hollow one.
 */
export class HtmlDashboardChartService {
  constructor(
    private readonly markup: HtmlMarkupService = new HtmlMarkupService(),
    private readonly summaries: RunHistorySummaryService = new RunHistorySummaryService(),
  ) {}

  /**
   * The strip of a check's newest results at one location, oldest on the left.
   *
   * @param location - the location, for the text alternative.
   * @param recent - the results, oldest first.
   * @returns one `<svg class="strip" role="img">`.
   */
  renderStrip(location: string, recent: readonly IRunHistoryResult[]): string {
    const width = recent.length * stripStep;
    const marks = recent.map((result, index) =>
      this.renderStripMark(result.status, index * stripStep),
    );
    const countOf = (status: MonitorCheckStatus): number =>
      recent.filter((result) => result.status === status).length;
    const counts = [`${countOf(MonitorCheckStatus.passed)} passed`];
    for (const status of [MonitorCheckStatus.failed, MonitorCheckStatus.skipped]) {
      if (countOf(status) > 0) {
        counts.push(`${countOf(status)} ${status}`);
      }
    }
    const label = `Last ${countNoun(recent.length, 'run')} in ${location}: ${counts.join(', ')}. Oldest on the left.`;
    return (
      `<svg class="strip" width="${width}" height="20" viewBox="0 0 ${width} 20" role="img" ` +
      `aria-label="${this.escape(label)}">${marks.join('')}</svg>`
    );
  }

  /**
   * The legend's three sample strips, a passed, a failed and a skipped run each.
   *
   * @returns one `<svg>` per status, decorative.
   */
  renderLegendStrips(): string[] {
    return [MonitorCheckStatus.passed, MonitorCheckStatus.failed, MonitorCheckStatus.skipped].map(
      (status) =>
        `<svg class="strip k" width="12" height="20" viewBox="0 0 12 20" aria-hidden="true">${[
          0, 4, 8,
        ]
          .map((x) => this.renderStripMark(status, x))
          .join('')}</svg>`,
    );
  }

  /**
   * One row of daily bars per row given: the red top is the share of runs that failed, at least a quarter high so a
   * single failure shows; a ring under a bar marks missed runs; a day with no run is an empty bar.
   *
   * @param rows - the rows, each named and with its days; the dashboard gives one per location.
   * @param dates - the UTC days shown, oldest first.
   * @returns the rows and the date axis.
   */
  renderDailyBars(rows: readonly IChartBar[], dates: readonly string[]): string {
    const lines = rows.map(({ label, days: rowDays }) => {
      const days = new Map(rowDays.map((day) => [day.date, day]));
      const failingDays = dates.filter((date) => (days.get(date)?.failures ?? 0) > 0).length;
      const description = `${label}: ${dates.length} days, ${failingDays} with failures; see the list below.`;
      const bars = dates.map((date) => this.renderDayBar(days.get(date)));
      return (
        `<div class="lrow"><span class="lname">${this.escape(label)}</span>` +
        `<div class="bars" role="img" aria-label="${this.escape(description)}">${bars.join('')}</div></div>`
      );
    });
    return `<div class="days">${lines.join('')}</div>${this.renderAxis(dates)}`;
  }

  /**
   * The p95 of each day per location, as a stepped line on a log scale of the latency buckets reached.
   *
   * @param locations - the check at each location; each draws its own line style.
   * @param dates - the UTC days shown, oldest first.
   * @returns the line key, the chart and the date axis; a sentence instead when no day has a latency.
   */
  renderLatencyChart(
    locations: readonly IDashboardCheckLocation[],
    dates: readonly string[],
  ): string {
    const series = locations.map(({ summary }) => {
      const days = new Map((summary?.days ?? []).map((day) => [day.date, day]));
      return dates.map((date) => this.readBucketIndex(days.get(date)));
    });
    const indexes = series.flat().filter((index): index is number => index !== null);
    if (indexes.length === 0) {
      return '<p class="note">No run in these days has a latency: every result was skipped.</p>';
    }
    const low = Math.max(0, Math.min(...indexes) - 1);
    const high = Math.min(historyLatencyBucketBoundsMs.length, Math.max(...indexes) + 1);
    const toY = (index: number): string => (100 - ((index - low) / (high - low)) * 100).toFixed(2);
    const width = dates.length * chartDayWidth;
    const levels = Array.from({ length: high - low + 1 }, (_, offset) => low + offset);
    const labels = levels.map(
      (index) =>
        `<span class="yl" style="top:${toY(index)}%">${this.escape(this.describeBucket(index))}</span>`,
    );
    const grid = levels.map(
      (index) =>
        `<line x1="0" x2="${width}" y1="${toY(index)}" y2="${toY(index)}" vector-effect="non-scaling-stroke"/>`,
    );
    const lines = series.flatMap((points, position) => this.renderLine(points, position, toY));
    const label = this.describeRange(indexes);
    return [
      this.renderKey(locations),
      `<div class="lat" role="img" aria-label="${this.escape(label)}">${labels.join('')}`,
      `<svg viewBox="0 0 ${width} 100" preserveAspectRatio="none" aria-hidden="true">`,
      `<g class="grid">${grid.join('')}</g>${lines.join('')}</svg></div>`,
      this.renderAxis(dates),
    ].join('');
  }

  /** One mark of a strip at `x`: a short bar, a full-height bar or a hollow short bar. */
  private renderStripMark(status: MonitorCheckStatus, x: number): string {
    if (status === MonitorCheckStatus.failed) {
      return `<rect class="tf" x="${x}" y="0" width="3" height="20"/>`;
    }
    if (status === MonitorCheckStatus.skipped) {
      return `<rect class="ts" x="${x + 0.5}" y="12.5" width="2" height="7"/>`;
    }
    return `<rect class="tp" x="${x}" y="12" width="3" height="8"/>`;
  }

  /** One day's bar. */
  private renderDayBar(day: IChartBar['days'][number] | undefined): string {
    if (day === undefined || day.runs === 0) {
      return '<span class="d"><span class="e"></span></span>';
    }
    const missed = day.missedRuns > 0 ? '<span class="m"></span>' : '';
    if (day.failures === 0) {
      return `<span class="d"><span class="p"></span>${missed}</span>`;
    }
    const share = Math.max(25, (day.failures / day.runs) * 100).toFixed(1);
    return `<span class="d"><span class="f" style="height:${share}%"></span><span class="p"></span>${missed}</span>`;
  }

  /** The first and last day under a chart. */
  private renderAxis(dates: readonly string[]): string {
    return `<div class="axis" aria-hidden="true"><span>${dates[0] ?? ''}</span><span>${dates.at(-1) ?? ''}</span></div>`;
  }

  /** Which line style draws which location. */
  private renderKey(locations: readonly IDashboardCheckLocation[]): string {
    const items = locations.map(({ location }, position) => {
      const lineClass = this.pickLineClass(position);
      const name = htmlDashboardLineNames[position % htmlDashboardLineNames.length] ?? '';
      return (
        `<li><svg width="28" height="8" aria-hidden="true"><line class="${lineClass}" x1="0" x2="28" y1="4" y2="4"/>` +
        `</svg>${this.escape(`${location}, ${name}`)}</li>`
      );
    });
    return `<ul class="key" aria-label="Lines">${items.join('')}</ul>`;
  }

  /** One location's stepped line, broken where a day has no latency. */
  private renderLine(
    points: ReadonlyArray<number | null>,
    position: number,
    toY: (index: number) => string,
  ): string[] {
    const segments: string[][] = [];
    let segment: string[] = [];
    points.forEach((index, day) => {
      if (index === null) {
        segment = [];
        return;
      }
      if (segment.length === 0) {
        segments.push(segment);
      }
      segment.push(
        `${day * chartDayWidth},${toY(index)}`,
        `${(day + 1) * chartDayWidth},${toY(index)}`,
      );
    });
    const lineClass = this.pickLineClass(position);
    return segments.map(
      (coordinates) =>
        `<polyline class="${lineClass}" points="${coordinates.join(' ')}" vector-effect="non-scaling-stroke"/>`,
    );
  }

  /** The bucket index a day's p95 reached, the over bucket after the last bound; `null` with no latency counted. */
  private readBucketIndex(day: IRunHistoryDay | undefined): number | null {
    const p95 =
      day === undefined ? null : this.summaries.readLatencyPercentile(day.latencyBuckets, 0.95);
    if (p95 === null) {
      return null;
    }
    const index = historyLatencyBucketBoundsMs.indexOf(p95);
    return index === -1 ? historyLatencyBucketBoundsMs.length : index;
  }

  /** The latency chart's text alternative: the lowest and highest p95 bucket reached. */
  private describeRange(indexes: readonly number[]): string {
    const lowest = this.describeBucket(Math.min(...indexes));
    const highest = this.describeBucket(Math.max(...indexes));
    return `p95 per day, the latency bucket reached, from ${lowest} to ${highest}.`;
  }

  /** A bucket index as its bound, such as `≤ 1,024 ms`, or `> 262,144 ms` for the over bucket. */
  private describeBucket(index: number): string {
    return toLatencyText(
      historyLatencyBucketBoundsMs[index] ?? Number.POSITIVE_INFINITY,
      lastBoundMs,
    );
  }

  /** The line class of the location at a position, repeating after the last. */
  private pickLineClass(position: number): string {
    return htmlDashboardLineClasses[position % htmlDashboardLineClasses.length] ?? '';
  }

  /** Escapes text for an element or a quoted attribute. */
  private escape(text: string): string {
    return this.markup.escape(text, htmlDashboardRedactionSet);
  }
}
