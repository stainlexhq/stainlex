import { linkedPageComponentStatuses } from '../constants/linked-page-component-statuses.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import type { ILocalDay } from '../interfaces/i-local-day.js';
import type { ISiteComponentFigures } from '../interfaces/i-site-component-figures.js';
import type { ISiteFigures } from '../interfaces/i-site-figures.js';
import type { ISiteFiguresSource } from '../interfaces/i-site-figures-source.js';
import type { ISiteUptimeRun } from '../interfaces/i-site-uptime-run.js';
import type { IUptimeDay } from '../interfaces/i-uptime-day.js';
import type { OverallStatusService } from './overall-status.service.js';
import type { UptimeService } from './uptime.service.js';
import type { UptimeDayService } from './uptime-day.service.js';

/**
 * Works out what the public model says that no row holds: each component's shown status and uptime, and the status of the
 * page (F50, design part 1 §4.3, part 2 §8.4).
 */
export class SiteFiguresService {
  /**
   * @param overallStatuses - applies the rules for the page as a whole.
   * @param uptimeDays - works out a component's days.
   * @param uptimes - makes one figure of them.
   */
  constructor(
    private readonly overallStatuses: OverallStatusService,
    private readonly uptimeDays: UptimeDayService,
    private readonly uptimes: UptimeService,
  ) {}

  /**
   * @param rows - the page's rows.
   * @param days - the days its uptime covers, today cut at the moment the figures are for.
   * @returns the figures of every component on the page. One without an open span has none, and the mapper refuses it:
   *   nobody may guess what is shown to readers. A page without components has the status of its list of other status pages.
   */
  workOutFigures(rows: ISiteFiguresSource, days: readonly ILocalDay[]): ISiteFigures {
    const spansById = Map.groupBy(rows.spans, ({ componentId }) => componentId);
    const importedDaysById = Map.groupBy(rows.importedDays, ({ componentId }) => componentId);
    const components = new Map<string, ISiteComponentFigures>();
    for (const { id, startDate, archivedAtMs } of rows.components) {
      const spans = spansById.get(id) ?? [];
      const shownSpan = spans.find(({ endedAtMs }) => endedAtMs === null);
      if (archivedAtMs !== null || shownSpan === undefined) continue;
      const uptimeDays = this.uptimeDays.workOutDays(
        {
          startDate,
          spans: spans.map(({ status, startedAtMs, endedAtMs }) => {
            return { status, startedAt: startedAtMs, endedAt: endedAtMs };
          }),
          storedDays: importedDaysById.get(id) ?? [],
        },
        days,
      );
      components.set(id, {
        shownStatus: shownSpan.status,
        uptimePercent: this.uptimes.workOutPercent(uptimeDays),
        runs: joinDays(uptimeDays),
      });
    }
    const isWithoutComponents = rows.components.every(({ archivedAtMs }) => archivedAtMs !== null);
    const shownStatuses = isWithoutComponents
      ? rows.linkedStates
          .filter((state) => state !== null)
          .map((state) => linkedPageComponentStatuses[state])
      : [...components.values()].map(({ shownStatus }) => shownStatus);
    return { overallStatus: this.overallStatuses.resolveOverallStatus(shownStatuses), components };
  }
}

/** @returns the days with trouble or without information, those next to each other that look the same as one run. */
function joinDays(days: readonly IUptimeDay[]): ISiteUptimeRun[] {
  const runs: ISiteUptimeRun[] = [];
  let stateBefore: IUptimeDay['state'] = ComponentStatus.operational;
  for (const { date, state } of days) {
    const lastRun = runs.at(-1);
    if (state !== ComponentStatus.operational && state !== stateBefore) {
      runs.push({ firstDay: date, dayCount: 1, status: state });
    } else if (state !== ComponentStatus.operational && lastRun !== undefined) {
      lastRun.dayCount += 1;
    }
    stateBefore = state;
  }
  return runs;
}
