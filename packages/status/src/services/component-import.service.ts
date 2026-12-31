import { claimedByHand } from '../constants/component-statuses.constant.js';
import { importActions } from '../constants/import-actions.constant.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IChangeText } from '../interfaces/i-change-text.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
import type {
  IImportedComponent,
  IImportedComponentDay,
  ImportedGroup,
} from '../interfaces/i-imported-component.js';
import type { IPageTimeZoneRow } from '../interfaces/i-page-time-zone-row.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ComponentHistoryService } from './component-history.service.js';
import type { ComponentStatusService } from './component-status.service.js';
import type { LocalTimeService } from './local-time.service.js';

/** A description of the JSON list; an empty one is none, and none never clears the one that is here. */
const descriptionSql = "NULLIF(TRIM(value ->> 'description'), '')";

/**
 * Writes the components of another status page under the ids, the places and the dates they had there (F50, design part 3 §13;
 * part 2 §8.4).
 *
 * @remarks
 * Each call is one batch and one row of the change log, however many rows it brings. A row that is there already is written
 * over, so that a batch can come twice. What an import may write over is for its caller to know.
 */
export class ComponentImportService {
  /**
   * @param store - writes the page.
   * @param statuses - keeps the record of what each component shows.
   * @param history - works that record out again.
   * @param localTimes - finds the moment a day starts in the page's zone, and which day it is there.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'contentWrites'>,
    private readonly statuses: ComponentStatusService,
    private readonly history: ComponentHistoryService,
    private readonly localTimes: LocalTimeService,
  ) {}

  /**
   * Writes groups. They come before their components.
   *
   * @param request - for whom.
   * @param groups - the groups.
   * @returns the change as logged.
   */
  writeGroups(request: IContentRequest, groups: readonly ImportedGroup[]): Promise<IChangeRecord> {
    const text = { name: 'groups', text: joinNames(groups) };
    return this.write(request, importActions.groups, text, () =>
      Promise.resolve({
        statements: [
          {
            sql: `INSERT INTO componentGroup (id, pageId, name, description, position, createdAt, updatedAt)
  SELECT value ->> 'id', ?1, value ->> 'name', ${descriptionSql}, value ->> 'position', value ->> 'createdAtMs',
    value ->> 'updatedAtMs'
  FROM json_each(?2) WHERE TRUE
  ON CONFLICT (id) DO UPDATE SET name = excluded.name, position = excluded.position,
    description = COALESCE(excluded.description, componentGroup.description), createdAt = excluded.createdAt, updatedAt = excluded.updatedAt`,
            values: [request.change.pageId, JSON.stringify(groups)],
          },
        ],
        replacedTexts: [],
      }),
    );
  }

  /**
   * Writes components, each with its record: it worked from its first day until it got the status it has now. When the old page
   * hides its uptime, nobody knows what was before the import, and the record begins there.
   *
   * @param request - for whom.
   * @param components - the components.
   * @returns the change as logged.
   */
  writeComponents(
    request: IContentRequest,
    components: readonly IImportedComponent[],
  ): Promise<IChangeRecord> {
    const { pageId } = request.change;
    const text = { name: 'components', text: joinNames(components) };
    return this.write(request, importActions.components, text, async ({ reader, atMs }) => {
      const timeZone = await readTimeZone(reader, pageId);
      const claims = components.flatMap((component) => this.toClaims(component, timeZone, atMs));
      const starts = components.map(({ id }) => ({ componentId: id, startMs: 0 }));
      return {
        statements: [
          toComponentsInsert(pageId, components),
          ...toClaimStatements(claims, components),
          ...(await this.history.planSpans(reader, starts)),
          ...this.statuses.toSpanStatements(pageId, atMs),
        ],
        replacedTexts: [],
      };
    });
  }

  /**
   * Writes the downtime of whole past days, which counts in place of what the record says of them. A day without downtime is
   * written too, because an incident that was typed in afterwards takes nothing off at Statuspage. **Today is left out:** a
   * stored day would hide what still happens on it.
   *
   * @param request - for whom.
   * @param days - the days, of components that are on the page.
   * @returns the change as logged.
   */
  writeDays(
    request: IContentRequest,
    days: readonly IImportedComponentDay[],
  ): Promise<IChangeRecord> {
    const text = { name: 'days', text: String(days.length) };
    return this.write(request, importActions.days, text, async ({ reader, atMs }) => {
      const timeZone = await readTimeZone(reader, request.change.pageId);
      const today = this.localTimes.cutLatestDays(1, atMs, timeZone)[0]?.date ?? '';
      return {
        statements: [
          {
            sql: `INSERT INTO componentDay (componentId, day, majorSeconds, partialSeconds)
  SELECT component.id, value ->> 'day', value ->> 'majorSeconds', value ->> 'partialSeconds'
  FROM json_each(?2) JOIN component ON component.id = value ->> 'componentId'
  WHERE component.pageId = ?1 AND value ->> 'day' < ?3
  ON CONFLICT (componentId, day) DO UPDATE SET majorSeconds = excluded.majorSeconds,
    partialSeconds = excluded.partialSeconds`,
            values: [request.change.pageId, JSON.stringify(days), today],
          },
        ],
        replacedTexts: [],
      };
    });
  }

  /** Writes one batch, logged as a change of the page. */
  private write(
    request: IContentRequest,
    action: string,
    writtenText: IChangeText,
    plan: IContentWrite['plan'],
  ): Promise<IChangeRecord> {
    const { change, seenRevision } = request;
    const target = { kind: ChangeTargetKind.page, id: change.pageId };
    return this.store.contentWrites.write({
      seenRevision,
      change: { ...change, action, target, writtenTexts: [writtenText] },
      plan,
    });
  }

  /** @returns what a component had by itself: working from its first day, and its present status since it got that. */
  private toClaims(
    component: IImportedComponent,
    timeZone: string,
    atMs: number,
  ): IComponentClaim[] {
    const { createdAtMs, id, isUptimeShown, ownStatus, ownStatusSinceMs, startDate } = component;
    const { moment } = this.localTimes.readTime(`${startDate ?? ''}T00:00`, timeZone);
    // A day of another zone may begin only later here, and nothing is on record before its time.
    const beganMs = Math.min(moment === null ? createdAtMs : Date.parse(moment), atMs);
    const firstMs = isUptimeShown ? beganMs : atMs;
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
}

/** @returns the names, each on a line of its own, as the change log keeps them. */
function joinNames(parts: readonly ImportedGroup[]): string {
  return parts.map(({ name }) => name).join('\n');
}

/** @returns the zone the page's days are cut in. */
async function readTimeZone(reader: IStatusReader, pageId: string): Promise<string> {
  const [page] = await reader.readAll<IPageTimeZoneRow>({
    sql: 'SELECT timeZone FROM page WHERE id = ?1',
    values: [pageId],
  });
  return page?.timeZone ?? 'UTC';
}

/** @returns the statement that writes the components, whatever only this page knows of them left alone. */
function toComponentsInsert(
  pageId: string,
  components: readonly IImportedComponent[],
): IStatusStatement {
  return {
    sql: `INSERT INTO component (id, pageId, groupId, name, description, position, startDate, ownStatus, isUptimeShown,
    isShownOnlyWhenDegraded, createdAt, updatedAt)
  SELECT value ->> 'id', ?1, (SELECT id FROM componentGroup WHERE id = value ->> 'groupId'), value ->> 'name',
    ${descriptionSql}, value ->> 'position', value ->> 'startDate', value ->> 'ownStatus', value ->> 'isUptimeShown',
    value ->> 'isShownOnlyWhenDegraded', value ->> 'createdAtMs', value ->> 'updatedAtMs'
  FROM json_each(?2) WHERE TRUE
  ON CONFLICT (id) DO UPDATE SET groupId = excluded.groupId, name = excluded.name,
    description = COALESCE(excluded.description, component.description), position = excluded.position, startDate = excluded.startDate, ownStatus = excluded.ownStatus,
    isUptimeShown = excluded.isUptimeShown, isShownOnlyWhenDegraded = excluded.isShownOnlyWhenDegraded,
    createdAt = excluded.createdAt, updatedAt = excluded.updatedAt`,
    values: [pageId, JSON.stringify(components)],
  };
}

/** @returns the statements that put what the components had by themselves in place of what was on record. */
function toClaimStatements(
  claims: readonly IComponentClaim[],
  components: readonly IImportedComponent[],
): IStatusStatement[] {
  return [
    {
      sql: `DELETE FROM componentClaim WHERE claimedBy = '${claimedByHand}'
  AND componentId IN (SELECT value FROM json_each(?1))`,
      values: [JSON.stringify(components.map(({ id }) => id))],
    },
    {
      sql: `INSERT INTO componentClaim (componentId, claimedBy, status, startedAt, endedAt)
  SELECT value ->> 'componentId', '${claimedByHand}', value ->> 'status', value ->> 'startedAt', value ->> 'endedAt'
  FROM json_each(?1)`,
      values: [JSON.stringify(claims)],
    },
  ];
}
