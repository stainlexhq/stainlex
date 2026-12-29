import { stateByStatus, troubleStatuses } from '../constants/page-states.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import type { ISiteDays } from '../interfaces/i-site-days.js';
import type { ISiteUptime } from '../interfaces/i-site-uptime.js';
import type { ISiteUptimeRun } from '../interfaces/i-site-uptime-run.js';
import type { PageTimeService } from './page-time.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const words = pageWords.parts;

const HUNDREDTHS_PER_PERCENT = 100;

/**
 * Draws a part's last 90 days (F50 look §7).
 *
 * @remarks
 * Good days are the background of the bars, and days next to each other that look the same are one element. So a part
 * without trouble has none, and a page with 1,100 parts stays small.
 */
export class UptimeBarService {
  /** @param time - counts and writes days. */
  constructor(private readonly time: PageTimeService) {}

  /**
   * @param name - the part's name.
   * @param uptime - its last 90 days.
   * @param days - the days the bars show.
   * @returns the bars, which are one picture with a sentence for a screen reader, and the uptime in per cent.
   */
  renderBars(name: string, uptime: ISiteUptime, days: ISiteDays): SafeHtml {
    const bars = uptime.runs.map((run) => this.renderRun(run, days));
    const figure =
      uptime.uptimePercent === null
        ? ''
        : safeHtml`\n<span class="figure">${formatPercent(uptime.uptimePercent)}</span>`;
    return safeHtml`<span class="uptime-bars" role="img" aria-label="${this.describeBars(name, uptime, days)}">${bars}</span>${figure}`;
  }

  /** @returns the element of a run; none for a run without trouble, such as days with only maintenance. */
  private renderRun({ firstDay, dayCount, status }: ISiteUptimeRun, days: ISiteDays): SafeHtml {
    if (status !== null && !troubleStatuses.includes(status)) return safeHtml``;
    const length = dayCount === 1 ? '' : ` days-${dayCount}`;
    const state = status === null ? 'is-unknown' : `state-${stateByStatus[status]}`;
    return safeHtml`<i class="day-${this.time.countDays(days.firstDay, firstDay)}${length} ${state}"></i>`;
  }

  /** @returns the bars as a sentence. */
  private describeBars(name: string, { runs }: ISiteUptime, days: ISiteDays): string {
    const unknownRuns = runs.filter(({ status }) => status === null);
    const barCount = this.time.countDays(days.firstDay, days.lastDay) + 1;
    if (sumDays(unknownRuns) === barCount) return words.barsUnknown(name);
    const troubleDays = sumDays(
      runs.filter(({ status }) => status !== null && troubleStatuses.includes(status)),
    );
    const trouble =
      troubleDays === 0 ? words.barsWithoutTrouble(name) : words.barsWithTrouble(name, troubleDays);
    return `${trouble}${this.describeUnknownDays(unknownRuns, days)}`;
  }

  /** @returns the sentences about days without information; empty when there are none. */
  private describeUnknownDays(unknownRuns: readonly ISiteUptimeRun[], days: ISiteDays): string {
    const first = unknownRuns.find(({ firstDay }) => firstDay === days.firstDay);
    const otherDays = sumDays(unknownRuns.filter((run) => run !== first));
    const before =
      first === undefined
        ? ''
        : words.unknownBefore(
            this.time.formatLongDay(this.time.addDays(first.firstDay, first.dayCount)),
          );
    return `${before}${otherDays === 0 ? '' : words.unknownDays(otherDays)}`;
  }
}

/** @returns how many days the runs cover. */
function sumDays(runs: readonly ISiteUptimeRun[]): number {
  return runs.reduce((sum, { dayCount }) => sum + dayCount, 0);
}

/** @returns `99.98%`, rounded down, so that 100% always means that no outage was counted. */
function formatPercent(percent: number): string {
  // The figure may be a hair under its last decimal, as 99.99 * 100 is.
  const hundredths = Math.floor(percent * HUNDREDTHS_PER_PERCENT + 1e-6);
  return hundredths % HUNDREDTHS_PER_PERCENT === 0
    ? `${hundredths / HUNDREDTHS_PER_PERCENT}%`
    : `${(hundredths / HUNDREDTHS_PER_PERCENT).toFixed(2)}%`;
}
