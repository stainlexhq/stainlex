import {
  ComponentStatus,
  type ILocalDay,
  type IStatusReader,
  LocalTimeService,
  uptimeDayCount,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { importRules, usualTimeZone } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { OutageDay } from '../interfaces/i-outage-day.js';
import type { IStagedOutage, StagedComponent } from '../interfaces/i-staged-documents.js';
import type { ImportStagingService } from './import-staging.service.js';
import { OutageDayService } from './outage-day.service.js';

type UptimeItem = IImportItem<ImportItemKind.uptime | ImportItemKind.dayUnderWay>;

/** The time zone of the page here. */
interface ITimeZoneRow {
  timeZone: string;
}

/** @returns whether something was down on a day. */
function isDown({ majorSeconds, partialSeconds }: OutageDay): boolean {
  return majorSeconds + partialSeconds > 0;
}

/** @returns some days next to each other with the same downtime as a row of the staging table. */
function toUptimeItem(
  kind: UptimeItem['kind'],
  componentId: string,
  { day: firstDay, majorSeconds, partialSeconds }: OutageDay,
  lastDay = firstDay,
): UptimeItem {
  return {
    ...{ kind, externalId: `${componentId}/${firstDay}/${lastDay}`, state: ImportItemState.read },
    document: { componentId, firstDay, lastDay, majorSeconds, partialSeconds },
  };
}

/** @returns past days as rows: each with downtime by itself, and those without that stand together as one. */
function toPastItems(componentId: string, days: readonly OutageDay[]): UptimeItem[] {
  const items: UptimeItem[] = [];
  let quiet: OutageDay[] = [];
  const endQuiet = (): void => {
    const [first] = quiet;
    const last = quiet.at(-1);
    if (first && last)
      items.push(toUptimeItem(ImportItemKind.uptime, componentId, first, last.day));
    quiet = [];
  };
  for (const day of days) {
    if (!isDown(day)) {
      quiet.push(day);
      continue;
    }
    endQuiet();
    items.push(toUptimeItem(ImportItemKind.uptime, componentId, day));
  }
  endQuiet();
  return items;
}

/**
 * Works the uptime of past days out from the staged outages, for a service that gives those and no days (F50, task 1908).
 *
 * @remarks
 * Which day an outage belongs to depends on the time zone. Instatus does not say which one the page there had, so it is the one of the
 * page here, and of a new page {@link usualTimeZone}. In another zone all days are worked out anew, from the same outages.
 */
export class OutageUptimeService {
  private readonly days = new OutageDayService();

  private readonly localTimes: LocalTimeService;

  /**
   * @param reader - knows the zone of the page here.
   * @param staging - has the outages, and keeps the days.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly staging: ImportStagingService,
    clock: IClock,
  ) {
    this.localTimes = new LocalTimeService(clock);
  }

  /**
   * Adds to components that do not work since when that is so: since the outage that goes on, when there is one. A service may say only
   * when it changed anything about them, or nothing.
   *
   * @param importId - the import, of which the outages are read.
   * @param items - rows of components, and others.
   * @returns the rows.
   */
  async withStatusStart(
    importId: string,
    items: readonly IImportItem[],
  ): Promise<readonly IImportItem[]> {
    const dated: IImportItem[] = [];
    for (const item of items) {
      if (item.kind !== ImportItemKind.component) {
        dated.push(item);
        continue;
      }
      const document = item.document as StagedComponent;
      const startedAt = await this.findStatusStart(importId, document);
      dated.push(
        startedAt === null ? item : { ...item, document: { ...document, updated_at: startedAt } },
      );
    }
    return dated;
  }

  /**
   * Works out the days of all components, unless that is done and the zone is still the same.
   *
   * @param importId - the import, of which the outages and the components are read.
   */
  async workOut(importId: string): Promise<void> {
    const outages = await this.staging.find(importId, ImportItemKind.list, ImportItemKind.outage);
    // When the outages were read. One that goes on ends there: whatever comes later is on record here.
    const untilMs = outages?.document.readAtMs;
    if (untilMs === undefined) throw new RangeError('The outages are not read.');
    const zoneId = await this.readZone();
    const done = await this.staging.find(importId, ImportItemKind.list, ImportItemKind.uptime);
    if (done?.document.zoneId === zoneId && done.document.readAtMs === untilMs) return;
    const days = this.localTimes.cutLatestDays(uptimeDayCount + 1, untilMs, zoneId);
    const { component: kind } = ImportItemKind;
    for await (const batch of this.staging.readBatches(importId, kind, importRules.batchSize)) {
      const items: UptimeItem[] = [];
      for (const { document } of batch) {
        items.push(...this.toItems(document, await this.listOutages(importId, document.id), days));
      }
      const ids = batch.map(({ externalId }) => externalId);
      await this.staging.replaceUptimes(importId, ids, items);
    }
    await this.staging.save(importId, [
      {
        ...{ kind: ImportItemKind.list, externalId: ImportItemKind.uptime },
        state: ImportItemState.read,
        document: { nextPage: 0, isRefused: false, readAtMs: untilMs, zoneId },
      },
    ]);
  }

  /** @returns the days of a component since its first one, and today when it was down on it. */
  private toItems(
    { id, start_date }: StagedComponent,
    outages: readonly IStagedOutage[],
    days: readonly ILocalDay[],
  ): UptimeItem[] {
    const worked = this.days
      .workOutDays(outages, days)
      .filter(({ day }) => start_date === null || day >= start_date);
    // Its first day may still be to come.
    const today = worked.at(-1);
    if (today === undefined) return [];
    return [
      ...toPastItems(id, worked.slice(0, -1)),
      ...(isDown(today) ? [toUptimeItem(ImportItemKind.dayUnderWay, id, today)] : []),
    ];
  }

  private async findStatusStart(
    importId: string,
    { id, status }: StagedComponent,
  ): Promise<string | null> {
    if (status === String(ComponentStatus.operational)) return null;
    const outages = await this.listOutages(importId, id);
    const starts = outages
      .filter((outage) => outage.endedAt === null && String(outage.status) === status)
      .map(({ startedAt }) => startedAt);
    return starts.toSorted()[0] ?? null;
  }

  /** Reads the outages of one component, which stand together. */
  private async listOutages(importId: string, componentId: string): Promise<IStagedOutage[]> {
    const { batchSize } = importRules;
    const found: IStagedOutage[] = [];
    let after = `${componentId}/`;
    for (;;) {
      const batch = await this.staging.list(importId, ImportItemKind.outage, after, batchSize);
      const own = batch.map(({ document }) => document);
      found.push(...own.filter((outage) => outage.componentId === componentId));
      const last = batch.at(-1);
      if (last?.document.componentId !== componentId) return found;
      after = last.externalId;
    }
  }

  private async readZone(): Promise<string> {
    const [page] = await this.reader.readAll<ITimeZoneRow>({
      sql: 'SELECT timeZone FROM page ORDER BY id LIMIT 1',
      values: [],
    });
    return page?.timeZone ?? usualTimeZone;
  }
}
