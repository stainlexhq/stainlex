import { LocalTimeService, uptimeDayCount } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { statuspageApi } from '../constants/statuspage-api.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { IImportItem, IImportUptime } from '../interfaces/i-import-item.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type {
  IStatuspageComponent,
  IStatuspageUptime,
} from '../interfaces/i-statuspage-component.js';
import type { ISourceAnswer } from '../interfaces/i-source-api-client-parts.js';
import type { ImportStagingService } from './import-staging.service.js';
import { assertAnswered } from './source-answer.function.js';

type UptimeItem = IImportItem<ImportItemKind.uptime | ImportItemKind.dayUnderWay>;

/**
 * The place where a day ends last, twelve hours behind UTC: a day that is over there is over everywhere. It stands in for a zone
 * that nobody knows.
 */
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
   * Lists what is to be asked for some components: the days that the page can show, and today for those that somebody has changed
   * today. Statuspage does not list the statuses that were set by hand, and only today's downtime tells of one that is over.
   *
   * @param components - the components.
   * @param zoneId - the page's time zone, as IANA names it; `null` when nobody knows it.
   * @returns the rows; none for a component without uptime.
   */
  plan(components: readonly IStatuspageComponent[], zoneId: string | null): UptimeItem[] {
    const nowMs = this.clock.now().getTime();
    const days = this.localTimes.cutLatestDays(uptimeDayCount + 1, nowMs, zoneId ?? lastZone);
    const [firstDay, lastDay, today] = [days.at(0), days.at(-2), days.at(-1)];
    if (firstDay === undefined || lastDay === undefined || today === undefined) return [];
    const shown = components.filter(({ group, showcase }) => showcase && !group);
    const pastDays = shown
      .map(({ id, start_date }) => {
        const isYounger = start_date !== null && start_date > firstDay.date;
        return toWaitingItem(id, isYounger ? start_date : firstDay.date, lastDay.date);
      })
      .filter(({ document }) => document.firstDay <= document.lastDay);
    const changedToday = shown
      .filter(({ updated_at }) => Date.parse(updated_at) >= today.startsAt)
      .map(({ id }) => toWaitingItem(id, today.date, today.date, ImportItemKind.dayUnderWay));
    return [...pastDays, ...changedToday];
  }

  /**
   * Lists the same without the past days that a reading before a stop has asked for already: a day that is over does not change.
   *
   * @param importId - the import.
   * @param components - as in {@link plan}.
   * @param zoneId - as in {@link plan}.
   * @returns the rows.
   */
  async planMissing(
    importId: string,
    components: readonly IStatuspageComponent[],
    zoneId: string | null,
  ): Promise<UptimeItem[]> {
    const planned = this.plan(components, zoneId);
    const pastDays = planned.filter(({ kind }) => kind === ImportItemKind.uptime);
    const lastDay = pastDays[0]?.document.lastDay;
    if (lastDay === undefined) return planned;
    const ids = pastDays.map(({ document }) => document.componentId);
    const keptIds = await this.staging.keepUptimes(importId, ids, lastDay);
    return planned.filter(
      ({ document, kind }) => kind !== ImportItemKind.uptime || !keptIds.has(document.componentId),
    );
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
      await this.staging.save(run.importId, halve(item.document), [item]);
      return;
    }
    await this.staging.save(run.importId, [
      { ...item, state: ImportItemState.read, document: { ...item.document, ...sums } },
    ]);
  }
}

/** @returns the downtime in an answer; `null` twice when Statuspage gives none of this component. */
function toSums(
  path: string,
  answer: ISourceAnswer,
): Pick<IImportUptime, 'majorSeconds' | 'partialSeconds'> {
  if (refusalStatuses.includes(answer.status)) return { majorSeconds: null, partialSeconds: null };
  assertAnswered(statuspageApi.source, path, answer);
  const { major_outage, partial_outage } = answer.document as unknown as IStatuspageUptime;
  return { majorSeconds: major_outage, partialSeconds: partial_outage };
}

/** @returns the row of a range that is to be asked for. */
function toWaitingItem(
  componentId: string,
  firstDay: string,
  lastDay: string,
  kind: UptimeItem['kind'] = ImportItemKind.uptime,
): UptimeItem {
  return {
    kind,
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
