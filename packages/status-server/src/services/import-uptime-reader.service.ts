import { LocalTimeProblem, LocalTimeService, uptimeDayCount } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { IImportItem, IImportUptime } from '../interfaces/i-import-item.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type {
  IStatuspageComponent,
  IStatuspageUptime,
} from '../interfaces/i-statuspage-component.js';
import type { IStatuspageAnswer } from '../interfaces/i-statuspage-client-parts.js';
import type { ImportStagingService } from './import-staging.service.js';
import { assertAnswered } from './statuspage-answer.function.js';

type UptimeItem = IImportItem<ImportItemKind.uptime>;

/** The place where a day ends last, twelve hours behind UTC: a day that is over there is over everywhere. */
const lastZone = 'Etc/GMT+12';

/** What Statuspage answers for a component that shows no uptime (any more), starts later, or was deleted. */
const refusalStatuses = [403, 404, 422];

const dayMs = 86_400_000;

/**
 * Reads the downtime of each past day of a component (F50, design part 3 §13; part 2 §8.4).
 *
 * @remarks
 * Statuspage gives a sum for a range, and one request for each day would take a large account more than a day: 1,100
 * components for 90 days are 99,000 requests. So it first asks for the whole range. Without downtime there is none on any
 * day, and most components are done. Else each half is asked for by itself, down to single days. The ranges that are left to
 * ask for are rows, so a stop costs nothing.
 */
export class ImportUptimeReaderService {
  private readonly localTimes: LocalTimeService;

  /**
   * @param staging - keeps the ranges.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly staging: ImportStagingService,
    private readonly clock: IClock,
  ) {
    this.localTimes = new LocalTimeService(clock);
  }

  /**
   * Lists what is to be asked for some components: the days that the page can show, today left out.
   *
   * @param components - the components.
   * @param zoneId - the page's time zone, as Statuspage names it.
   * @returns one row for each component that shows its uptime and is older than today.
   */
  plan(components: readonly IStatuspageComponent[], zoneId: string): UptimeItem[] {
    const [firstDay = '', lastDay = ''] = this.findDays(zoneId);
    return components
      .filter(({ group, showcase }) => showcase && !group)
      .map(({ id, start_date }) => {
        const isYounger = start_date !== null && start_date > firstDay;
        return toWaitingItem(id, isYounger ? start_date : firstDay, lastDay);
      })
      .filter(({ document }) => document.firstDay <= document.lastDay);
  }

  /**
   * Asks for one range.
   *
   * @param run - the reading.
   * @param item - the range.
   */
  async readRange(run: IImportRun, item: UptimeItem): Promise<void> {
    const { componentId, firstDay, lastDay } = item.document;
    const path = `/pages/${encodeURIComponent(run.pageId)}/components/${encodeURIComponent(componentId)}/uptime`;
    const answer = await run.client.read(
      `${path}?start=${firstDay}&end=${lastDay}&skip_related_events=true`,
    );
    const sums = toSums(path, answer);
    const isDown = (sums.majorSeconds ?? 0) + (sums.partialSeconds ?? 0) > 0;
    if (isDown && firstDay < lastDay) {
      await this.staging.save(run.importId, halve(item.document), item);
      return;
    }
    await this.staging.save(run.importId, [
      { ...item, state: ImportItemState.read, document: { ...item.document, ...sums } },
    ]);
  }

  /** @returns the first and the last of the days that are over in the page's zone, or everywhere when nobody knows the zone. */
  private findDays(zoneId: string): [string | undefined, string | undefined] {
    const { problem } = this.localTimes.readTime('2000-01-01T00:00', zoneId);
    const knownZone = problem === LocalTimeProblem.invalidZone ? lastZone : zoneId;
    const nowMs = this.clock.now().getTime();
    const days = this.localTimes.cutLatestDays(uptimeDayCount + 1, nowMs, knownZone).slice(0, -1);
    return [days.at(0)?.date, days.at(-1)?.date];
  }
}

/** @returns the downtime in an answer; `null` twice when Statuspage gives none of this component. */
function toSums(
  path: string,
  answer: IStatuspageAnswer,
): Pick<IImportUptime, 'majorSeconds' | 'partialSeconds'> {
  if (refusalStatuses.includes(answer.status)) return { majorSeconds: null, partialSeconds: null };
  assertAnswered(path, answer);
  const { major_outage, partial_outage } = answer.document as unknown as IStatuspageUptime;
  return { majorSeconds: major_outage, partialSeconds: partial_outage };
}

/** @returns the row of a range that is to be asked for. */
function toWaitingItem(componentId: string, firstDay: string, lastDay: string): UptimeItem {
  return {
    kind: ImportItemKind.uptime,
    externalId: `${componentId}/${firstDay}/${lastDay}`,
    state: ImportItemState.waiting,
    document: { componentId, firstDay, lastDay, majorSeconds: null, partialSeconds: null },
  };
}

/** @returns the two halves of a range of several days. */
function halve({ componentId, firstDay, lastDay }: IImportUptime): UptimeItem[] {
  const firstMs = Date.parse(firstDay);
  const moreDays = (Date.parse(lastDay) - firstMs) / dayMs;
  const toDay = (count: number): string =>
    new Date(firstMs + count * dayMs).toISOString().slice(0, 10);
  const middle = Math.floor(moreDays / 2);
  return [
    toWaitingItem(componentId, firstDay, toDay(middle)),
    toWaitingItem(componentId, toDay(middle + 1), lastDay),
  ];
}
