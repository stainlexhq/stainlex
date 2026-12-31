import { claimedByHand, downtimeStatuses } from '../constants/component-statuses.constant.js';
import { importActions } from '../constants/import-actions.constant.js';
import { ImportDecision } from '../enums/import-decision.enum.js';
import { ImportedRowKind } from '../enums/imported-row-kind.enum.js';
import { IncidentOrigin } from '../enums/incident-origin.enum.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IImportPlan, IKeptRow } from '../interfaces/i-import-merge.js';
import type { IImportedComponentDay } from '../interfaces/i-imported-component.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { resolveImportDecision } from './import-decision.function.js';
import type { ImportMergeService } from './import-merge.service.js';
import type { LocalTimeService } from './local-time.service.js';
import { readPageTimeZone } from './read-page-time-zone.function.js';

const downtimeStatusesSql = downtimeStatuses.map((status) => `'${status}'`).join(', ');

/** A day that an import brings, with what is stored of it here. */
interface IPresentDayRow extends IImportedComponentDay {
  presentMajor: number | null;
  presentPartial: number | null;
  isCorrected: number | null;
}

/** The days, `YYYY-MM-DD`, on which something that was recorded here was down. */
interface IOwnOutage {
  componentId: string;
  firstDay: string;
  lastDay: string;
}

/**
 * Writes the downtime of whole past days as another status page counted it (F50, design part 2 §8.4, part 3 §13).
 *
 * @remarks
 * A day has no row in `importedRow`: a page with 50 components would get 4,500. Only an import writes `componentDay`, so a day that
 * stands there is what the last one wrote, unless `isCorrected` says otherwise. A day on which an outage was recorded here, by hand
 * or by an incident of this page, counts by that record, and the old page's figure would hide it.
 */
export class ComponentDayImportService {
  /**
   * @param merges - lets the import run again.
   * @param localTimes - finds which day it is in the page's zone.
   */
  constructor(
    private readonly merges: ImportMergeService,
    private readonly localTimes: LocalTimeService,
  ) {}

  /**
   * Writes the days. One without downtime is written too, because an incident that was typed in afterwards takes nothing off at
   * Statuspage. **Today is left out:** a stored day would hide what still happens on it.
   *
   * @param request - for whom.
   * @param days - the days, of components that are on the page.
   * @returns the days that count by what was recorded here.
   */
  write(
    request: IContentRequest,
    days: readonly IImportedComponentDay[],
  ): Promise<readonly IKeptRow[]> {
    return this.merges.write(request, importActions.days, (context) =>
      this.plan(context, request.change.pageId, days),
    );
  }

  private async plan(
    { atMs, reader }: IContentWriteContext,
    pageId: string,
    days: readonly IImportedComponentDay[],
  ): Promise<IImportPlan> {
    const timeZone = await readPageTimeZone(reader, pageId);
    const today = this.toDay(atMs, timeZone);
    const [rows, outages] = await Promise.all([
      readPresentDays(reader, pageId, days, today),
      this.readOwnOutages(reader, days, { atMs, timeZone }),
    ]);
    const decided = rows.map((row) => ({ row, decision: decideDay(row, outages) }));
    const dueRows = decided
      .filter(({ decision }) => [ImportDecision.add, ImportDecision.refresh].includes(decision))
      .map(({ row }) => row);
    return {
      statements: dueRows.length === 0 ? [] : [toDaysInsert(dueRows)],
      notes: [],
      writtenTexts: [{ name: 'days', text: String(dueRows.length) }],
      kept: decided
        .filter(({ decision }) => decision === ImportDecision.keep)
        .map(({ row: { componentId, day } }) => ({
          ...{ kind: ImportedRowKind.componentDay, id: componentId, day },
        })),
    };
  }

  /** @returns when something was down that was recorded here: set by hand after the import wrote the status, or said by an own incident. */
  private async readOwnOutages(
    reader: IStatusReader,
    days: readonly IImportedComponentDay[],
    { atMs, timeZone }: Pick<IContentWriteContext, 'atMs'> & { timeZone: string },
  ): Promise<IOwnOutage[]> {
    const rows = await reader.readAll<Omit<IComponentClaim, 'status'>>({
      sql: `SELECT componentId, startedAt, endedAt FROM componentClaim
  WHERE componentId IN (SELECT value FROM json_each(?1)) AND status IN (${downtimeStatusesSql})
    AND (endedAt IS NULL OR endedAt > startedAt)
    AND CASE claimedBy WHEN '${claimedByHand}' THEN startedAt > (SELECT at FROM importedRow
        WHERE kind = '${ImportedRowKind.componentStatus}' AND externalId = componentId)
      ELSE EXISTS (SELECT 1 FROM incident WHERE id = claimedBy AND origin <> '${IncidentOrigin.import}') END`,
      values: [JSON.stringify([...new Set(days.map(({ componentId }) => componentId))])],
    });
    return rows.map(({ componentId, endedAt, startedAt }) => ({
      componentId,
      firstDay: this.toDay(startedAt, timeZone),
      lastDay: this.toDay((endedAt ?? atMs) - 1, timeZone),
    }));
  }

  /** @returns the day of a moment in a zone. */
  private toDay(atMs: number, timeZone: string): string {
    return this.localTimes.cutLatestDays(1, atMs, timeZone)[0]?.date ?? '';
  }
}

/** @returns what the rule says of a day. */
function decideDay(row: IPresentDayRow, outages: readonly IOwnOutage[]): ImportDecision {
  const { componentId, day, isCorrected, majorSeconds, partialSeconds } = row;
  const isStored = row.presentMajor !== null;
  const stored = `${String(row.presentMajor)} ${String(row.presentPartial)}`;
  const isRecorded = outages.some(
    (outage) =>
      outage.componentId === componentId && outage.firstDay <= day && day <= outage.lastDay,
  );
  const own = isRecorded ? 'recorded here' : null;
  return resolveImportDecision({
    present: isStored ? stored : own,
    written: isStored && isCorrected === 0 ? stored : undefined,
    incoming: `${String(majorSeconds)} ${String(partialSeconds)}`,
  });
}

/** @returns the days before today of the components that are on the page, with what is stored of each. */
function readPresentDays(
  reader: IStatusReader,
  pageId: string,
  days: readonly IImportedComponentDay[],
  today: string,
): Promise<IPresentDayRow[]> {
  return reader.readAll<IPresentDayRow>({
    sql: `SELECT component.id AS componentId, brought.value ->> 'day' AS day, brought.value ->> 'majorSeconds' AS majorSeconds,
    brought.value ->> 'partialSeconds' AS partialSeconds, componentDay.majorSeconds AS presentMajor,
    componentDay.partialSeconds AS presentPartial, isCorrected
  FROM json_each(?2) AS brought CROSS JOIN component ON component.id = brought.value ->> 'componentId'
    LEFT JOIN componentDay ON componentDay.componentId = component.id AND componentDay.day = brought.value ->> 'day'
  WHERE component.pageId = ?1 AND archivedAt IS NULL AND brought.value ->> 'day' < ?3 ORDER BY brought.key`,
    values: [pageId, JSON.stringify(days), today],
  });
}

function toDaysInsert(rows: readonly IImportedComponentDay[]): IImportPlan['statements'][number] {
  return {
    sql: `INSERT INTO componentDay (componentId, day, majorSeconds, partialSeconds)
  SELECT value ->> 'componentId', value ->> 'day', value ->> 'majorSeconds', value ->> 'partialSeconds'
  FROM json_each(?1) WHERE TRUE
  ON CONFLICT (componentId, day) DO UPDATE SET majorSeconds = excluded.majorSeconds,
    partialSeconds = excluded.partialSeconds`,
    values: [JSON.stringify(rows)],
  };
}
