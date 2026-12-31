import { claimedByHand } from '../constants/component-statuses.constant.js';
import { importActions } from '../constants/import-actions.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { ImportedRowKind } from '../enums/imported-row-kind.enum.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import type { IComponentImportRow, IGroupImportRow } from '../interfaces/i-component-import-row.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IImportPlan, IImportSorting, IKeptRow } from '../interfaces/i-import-merge.js';
import type { IImportedComponent, ImportedGroup } from '../interfaces/i-imported-component.js';
import type { IRecordStart } from '../interfaces/i-record-start.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ComponentHistoryService } from './component-history.service.js';
import {
  componentParts,
  componentStatusPart,
  groupParts,
  type IImportPart,
  readPresentComponents,
  readPresentGroups,
  toComponentRow,
  toComponentsInsert,
  toGroupRow,
  toGroupsInsert,
  toPartText,
  toPartUpdate,
} from './component-import-parts.function.js';
import type { ComponentStatusService } from './component-status.service.js';
import type { ImportMergeService } from './import-merge.service.js';
import type { LocalTimeService } from './local-time.service.js';
import { readPageTimeZone } from './read-page-time-zone.function.js';

/** What keeps the record of what components showed. */
interface IRecordServices {
  /** Keeps the record of what each component shows. */
  statuses: ComponentStatusService;
  /** Works that record out again. */
  history: ComponentHistoryService;
  /** Finds the moment a day starts in the page's zone. */
  localTimes: LocalTimeService;
}

/** One part of some rows, with what becomes of each. */
interface ISortedPart<TRow> {
  part: IImportPart<TRow>;
  sorting: IImportSorting;
}

/** A row as the old page has it, as it is to be, and as it is here. */
interface IRowPair<TRow> {
  brought: TRow;
  /** Where the old page has no text, that of here. */
  row: TRow;
  present: TRow | undefined;
}

/** A component with its row. */
interface IComponentPair extends IRowPair<IComponentImportRow> {
  component: IImportedComponent;
}

/** The components whose record changes. */
interface IRecordChanges {
  /** The new ones. */
  added: readonly IComponentPair[];
  /** Those with another first day. */
  redated: readonly IComponentPair[];
  /** Those with another status. */
  refreshed: readonly IComponentPair[];
}

/**
 * Writes the components of another status page under the ids, the places and the dates they had there (F50, design part 3 §13).
 *
 * @remarks
 * Each call is one batch and one row of the change log, however many rows it brings. It adds what is missing, refreshes what nobody
 * has changed here, and touches nothing else ({@link ImportMergeService}).
 */
export class ComponentImportService {
  /**
   * @param merges - lets the import run again.
   * @param records - keep what the components showed.
   */
  constructor(
    private readonly merges: ImportMergeService,
    private readonly records: IRecordServices,
  ) {}

  /**
   * Writes groups. They come before their components.
   *
   * @param request - for whom.
   * @param groups - the groups.
   * @returns what somebody changed here, so that it stays.
   */
  writeGroups(
    request: IContentRequest,
    groups: readonly ImportedGroup[],
  ): Promise<readonly IKeptRow[]> {
    return this.merges.write(request, importActions.groups, async (context) => {
      const ids = groups.map(({ id }) => id);
      const presents = await readPresentGroups(context.reader, ids);
      const pairs = groups.map((group) => {
        const present = presents.get(group.id);
        return { present, brought: toGroupRow(group), row: toGroupRow(group, present) };
      });
      const rows = pairs.map(({ row }) => row);
      const sorted = await this.sortParts(context, groupParts, pairs);
      return {
        ...describeParts('groups', rows, sorted),
        statements: [
          ...toGroupsInsert(request.change.pageId, listAdded(rows, presents, sorted)),
          ...sorted.flatMap(({ part, sorting }) =>
            toPartUpdate('componentGroup', part, listRefreshed(rows, presents, sorting)),
          ),
        ],
      };
    });
  }

  /**
   * Writes components, each new one with its record: it worked from its first day until it got the status it has now. When the old page
   * hides its uptime, nobody knows what was before the import, and the record begins there.
   *
   * @param request - for whom.
   * @param components - the components.
   * @returns as {@link writeGroups}.
   */
  writeComponents(
    request: IContentRequest,
    components: readonly IImportedComponent[],
  ): Promise<readonly IKeptRow[]> {
    const { pageId } = request.change;
    return this.merges.write(request, importActions.components, async (context) => {
      const { reader } = context;
      const [presents, groupIds] = await Promise.all([
        readPresentComponents(
          reader,
          components.map(({ id }) => id),
        ),
        readGroupIds(reader, pageId),
      ]);
      const pairs = components.map((component) => {
        const present = presents.get(component.id);
        const brought = toComponentRow(component, groupIds);
        return { component, present, brought, row: toComponentRow(component, groupIds, present) };
      });
      const rows = pairs.map(({ row }) => row);
      const parts = [...componentParts, componentStatusPart];
      const sorted = await this.sortParts(context, parts, pairs);
      const added = listAdded(rows, presents, sorted);
      const inserts = toComponentsInsert(pageId, added);
      const updates = sorted.flatMap(({ part, sorting }) =>
        toPartUpdate('component', part, listRefreshed(rows, presents, sorting)),
      );
      const plan = describeParts('components', rows, sorted);
      if (inserts.length + updates.length === 0) return { ...plan, statements: [] };
      const isRefreshed = (kind: ImportedRowKind, { present, row }: IComponentPair): boolean =>
        present !== undefined &&
        sorted.some(({ part, sorting }) => part.kind === kind && sorting.dueIds.has(row.id));
      const records = await this.planRecords(context, pageId, {
        added: pairs.filter(({ row }) => added.includes(row)),
        redated: pairs.filter(
          (pair) =>
            isRefreshed(ImportedRowKind.component, pair) &&
            pair.component.isUptimeShown &&
            pair.row.startDate !== pair.present?.startDate,
        ),
        refreshed: pairs.filter((pair) => isRefreshed(ImportedRowKind.componentStatus, pair)),
      });
      return { ...plan, statements: [...inserts, ...updates, ...records] };
    });
  }

  /** Decides what becomes of each part of some rows. */
  private async sortParts<TRow extends IGroupImportRow>(
    context: IContentWriteContext,
    parts: ReadonlyArray<IImportPart<TRow>>,
    pairs: ReadonlyArray<IRowPair<TRow>>,
  ): Promise<Array<ISortedPart<TRow>>> {
    return Promise.all(
      parts.map(async (part) => {
        const candidates = pairs.map(({ brought, present, row }) => ({
          id: row.id,
          present: present === undefined ? null : toPartText(present, part),
          incoming: toPartText(brought, part),
          filled: toPartText(row, part),
        }));
        return { part, sorting: await this.merges.sort(context, part.kind, candidates) };
      }),
    );
  }

  /** @returns the statements that put on record what new components showed, and since when others have another status. */
  private async planRecords(
    { atMs, reader }: IContentWriteContext,
    pageId: string,
    { added, redated, refreshed }: IRecordChanges,
  ): Promise<IStatusStatement[]> {
    const { history, statuses } = this.records;
    const timeZone = await readPageTimeZone(reader, pageId);
    const claims = added.flatMap(({ component }) => this.toClaims(component, timeZone, atMs));
    const starts = added.map(({ row }) => ({ componentId: row.id, startMs: 0 }));
    const earlierStarts = redated.map(({ component }) => ({
      ...{ componentId: component.id, startMs: this.findBeginning(component, timeZone, atMs) },
    }));
    const changes = await Promise.all(
      refreshed.map(({ component: { id, ownStatus, ownStatusSinceMs } }) =>
        // What was recorded before stays: only from then on it is another one.
        history.planHandStatus(
          reader,
          { componentId: id, status: ownStatus, startedAt: Math.min(ownStatusSinceMs, atMs) },
          true,
        ),
      ),
    );
    return [
      ...(claims.length === 0
        ? []
        : [toClaimsInsert(claims), ...(await history.planSpans(reader, starts))]),
      ...(earlierStarts.length === 0
        ? []
        : [toEarlierStarts(earlierStarts), ...(await history.planSpans(reader, earlierStarts))]),
      ...changes.flatMap(({ statements }) => statements),
      ...statuses.toSpanStatements(pageId, atMs),
      ...toImportedMark(refreshed.map(({ row }) => row.id)),
    ];
  }

  /** @returns what a component had by itself: working from its first day, and its present status since it got that. */
  private toClaims(
    component: IImportedComponent,
    timeZone: string,
    atMs: number,
  ): IComponentClaim[] {
    const { id, isUptimeShown, ownStatus, ownStatusSinceMs } = component;
    const firstMs = isUptimeShown ? this.findBeginning(component, timeZone, atMs) : atMs;
    const operational = { componentId: id, status: ComponentStatus.operational };
    if (ownStatus === ComponentStatus.operational) {
      return [{ ...operational, startedAt: firstMs, endedAt: null }];
    }
    const sinceMs = Math.min(Math.max(ownStatusSinceMs, firstMs), atMs);
    const present = { componentId: id, status: ownStatus, startedAt: sinceMs, endedAt: null };
    return sinceMs === firstMs
      ? [present]
      : [{ ...operational, startedAt: firstMs, endedAt: sinceMs }, present];
  }

  /** @returns when a component began to count: with its first day, or when it was made. */
  private findBeginning(
    { createdAtMs, startDate }: IImportedComponent,
    timeZone: string,
    atMs: number,
  ): number {
    const { moment } = this.records.localTimes.readTime(`${startDate ?? ''}T00:00`, timeZone);
    // A day of another zone may begin only later here, and nothing is on record before its time.
    return Math.min(moment === null ? createdAtMs : Date.parse(moment), atMs);
  }
}

/** @returns what a batch notes, logs and leaves; the log names each row of which something is written. */
function describeParts<TRow extends IGroupImportRow>(
  name: string,
  rows: readonly TRow[],
  sorted: ReadonlyArray<ISortedPart<TRow>>,
): Omit<IImportPlan, 'statements'> {
  const isDue = ({ id }: TRow): boolean => sorted.some(({ sorting }) => sorting.dueIds.has(id));
  const names = rows.filter(isDue).map((row) => row.name);
  return {
    notes: sorted.flatMap(({ sorting }) => sorting.notes),
    writtenTexts: [{ name, text: names.join('\n') }],
    kept: sorted.flatMap(({ part: { kind }, sorting }) =>
      sorting.keptIds.map((id) => ({ kind, id })),
    ),
  };
}

/** @returns the rows that are not here and are to come. */
function listAdded<TRow extends IGroupImportRow>(
  rows: readonly TRow[],
  presents: ReadonlyMap<string, TRow>,
  sorted: ReadonlyArray<ISortedPart<TRow>>,
): TRow[] {
  return rows.filter(
    ({ id }) => !presents.has(id) && sorted.every(({ sorting }) => sorting.dueIds.has(id)),
  );
}

/** @returns the rows that are here and of which a part is refreshed. */
function listRefreshed<TRow extends IGroupImportRow>(
  rows: readonly TRow[],
  presents: ReadonlyMap<string, TRow>,
  { dueIds }: IImportSorting,
): TRow[] {
  return rows.filter(({ id }) => presents.has(id) && dueIds.has(id));
}

/** @returns the ids of the groups on the page. */
async function readGroupIds(reader: IStatusReader, pageId: string): Promise<ReadonlySet<string>> {
  const rows = await reader.readAll<Pick<IGroupImportRow, 'id'>>({
    sql: 'SELECT id FROM componentGroup WHERE pageId = ?1',
    values: [pageId],
  });
  return new Set(rows.map(({ id }) => id));
}

/** @returns the statement that marks the present status of components as the import's, also when somebody set another one after it began. */
function toImportedMark(componentIds: readonly string[]): IStatusStatement[] {
  if (componentIds.length === 0) return [];
  return [
    {
      sql: `UPDATE componentClaim SET isImported = 1
  WHERE claimedBy = '${claimedByHand}' AND endedAt IS NULL AND componentId IN (SELECT value FROM json_each(?1))`,
      values: [JSON.stringify(componentIds)],
    },
  ];
}

/** @returns the statement that records what new components had by themselves. */
function toClaimsInsert(claims: readonly IComponentClaim[]): IStatusStatement {
  return {
    sql: `INSERT INTO componentClaim (componentId, claimedBy, status, startedAt, endedAt, isImported)
  SELECT value ->> 'componentId', '${claimedByHand}', value ->> 'status', value ->> 'startedAt', value ->> 'endedAt', 1
  FROM json_each(?1)`,
    values: [JSON.stringify(claims)],
  };
}

/** @returns the statement that lets the record of components begin earlier, when they worked at its beginning. A later first day changes no record. */
function toEarlierStarts(starts: readonly IRecordStart[]): IStatusStatement {
  return {
    sql: `UPDATE componentClaim SET startedAt = part.value ->> 'startMs' FROM json_each(?1) AS part
  WHERE componentClaim.rowid = (SELECT rowid FROM componentClaim AS earliest WHERE earliest.componentId = part.value ->> 'componentId'
      AND earliest.claimedBy = '${claimedByHand}' ORDER BY earliest.startedAt, earliest.rowid LIMIT 1)
    AND status = '${ComponentStatus.operational}' AND startedAt > part.value ->> 'startMs'`,
    values: [JSON.stringify(starts)],
  };
}
