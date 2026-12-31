import type { IStatusStore } from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import {
  hasUpdatesSql,
  runningMaintenanceStatesSql,
} from '../constants/statuspage-open-states.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type {
  IImportComponentFacts,
  IImportEventFacts,
  IImportFacts,
  IImportPeopleRow,
  IImportTemplateFacts,
  IImportUptimeFacts,
} from '../interfaces/i-import-facts.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { INamedThings } from '../interfaces/i-import-report.js';
import type { StatuspageSubscriberCounts } from '../interfaces/i-statuspage-subscriber.js';
import type { ImportStagingService } from './import-staging.service.js';
import { resolveImportZone } from './import-time-zone.function.js';

/** What the report needs of one component. */
interface IComponentRow {
  name: string;
  isUptimeShown: number;
  isOnlyWhenDegraded: number;
}

/** A row with a name. */
interface INameRow {
  name: string;
}

/** A number that the database counted. */
interface ICountRow {
  count: number;
}

/** The lists of people. */
const peopleKinds = [
  ImportItemKind.activeSubscriber,
  ImportItemKind.quarantinedSubscriber,
  ImportItemKind.unsubscribed,
];

/** A postmortem that somebody has written and nobody has published (raw 18 §5). */
const isDraft = `(TRIM(COALESCE(documentJson ->> 'postmortem_body', '')) <> ''
      AND documentJson ->> 'postmortem_published_at' IS NULL)`;

/** @returns how many things there are, with the names of the first. */
function toNamedThings(names: readonly string[]): INamedThings {
  return { count: names.length, names: names.slice(0, importRules.namedAtMost) };
}

/** @returns how many people never confirmed, over all channels. */
function countUnconfirmed(counts: StatuspageSubscriberCounts): number {
  return Object.values(counts).reduce((sum, { unconfirmed }) => sum + unconfirmed, 0);
}

/** @returns how many more people Statuspage counts than its lists had, channel by channel. */
function countUnread(
  counts: StatuspageSubscriberCounts,
  people: readonly IImportPeopleRow[],
): number {
  return Object.entries(counts).reduce((sum, [mode, { active, quarantined }]) => {
    const readCount = people
      .filter((row) => row.mode === mode && row.kind !== ImportItemKind.unsubscribed)
      .reduce((count, row) => count + row.count, 0);
    return sum + Math.max(0, active + quarantined - readCount);
  }, 0);
}

/** @returns the lists that Statuspage did not give. */
function toRefusedLists(
  lists: ReadonlyArray<IImportItem<ImportItemKind.list>>,
): readonly ImportItemKind[] {
  return lists
    .filter(({ document }) => document.isRefused)
    .map(({ externalId }) => externalId as ImportItemKind);
}

/**
 * Counts what an import has read (F50, design part 3 §13).
 *
 * @remarks
 * The database counts, so that the texts of a thousand incidents and the addresses of 25,000 people never leave it. It only reads.
 */
export class ImportFactsService {
  /**
   * @param reader - counts the rows.
   * @param staging - reads single rows.
   */
  constructor(
    private readonly reader: IStatusStore['reader'],
    private readonly staging: Pick<ImportStagingService, 'list'>,
  ) {}

  /**
   * Counts everything.
   *
   * @param importId - the import.
   * @returns the counts; `null` when there is no such import, or not everything has been read.
   */
  async readFacts(importId: string): Promise<IImportFacts | null> {
    const [[start], [page]] = await Promise.all([
      this.staging.list(importId, ImportItemKind.import, '', 1),
      this.staging.list(importId, ImportItemKind.page, '', 1),
    ]);
    if (start?.state !== ImportItemState.read || page === undefined) return null;
    const [
      components,
      events,
      draftNames,
      emptyNames,
      templates,
      metrics,
      people,
      counts,
      uptime,
      lists,
    ] = await Promise.all([
      this.readComponents(importId),
      this.readEvents(importId),
      this.readNames(importId, ImportItemKind.incident, `AND ${isDraft}`),
      this.readNames(importId, ImportItemKind.incident, `AND NOT ${hasUpdatesSql}`),
      this.readTemplates(importId),
      this.readNames(importId, ImportItemKind.metric),
      this.readPeople(importId),
      this.staging.list(importId, ImportItemKind.subscriberCounts, '', 1),
      this.readUptime(importId),
      this.staging.list(importId, ImportItemKind.list, '', 100),
    ]);
    const counted = counts[0]?.document ?? {};
    return {
      ...{ page: page.document, zoneId: resolveImportZone(page.document.time_zone) },
      ...{ components, events, templates, people, uptime },
      drafts: toNamedThings(draftNames),
      emptyEvents: toNamedThings(emptyNames),
      metrics: toNamedThings(metrics),
      unconfirmedCount: countUnconfirmed(counted),
      unreadCount: countUnread(counted, people),
      refusedLists: toRefusedLists(lists),
    };
  }

  /** Statuspage lists each group among the components too. */
  private async readComponents(importId: string): Promise<IImportComponentFacts> {
    const [rows, [groups]] = await Promise.all([
      this.reader.readAll<IComponentRow>({
        sql: `SELECT documentJson ->> 'name' AS name, documentJson ->> 'showcase' AS isUptimeShown,
    documentJson ->> 'only_show_if_degraded' AS isOnlyWhenDegraded
  FROM importItem WHERE importId = ?1 AND kind = ?2 AND documentJson ->> 'group' = 0
  ORDER BY documentJson ->> 'position', externalId`,
        values: [importId, ImportItemKind.component],
      }),
      this.reader.readAll<ICountRow>({
        sql: 'SELECT COUNT(*) AS count FROM importItem WHERE importId = ?1 AND kind = ?2',
        values: [importId, ImportItemKind.componentGroup],
      }),
    ]);
    const nameThose = (isWanted: (row: IComponentRow) => boolean): INamedThings =>
      toNamedThings(rows.filter(isWanted).map(({ name }) => name));
    return {
      count: rows.length,
      groupCount: groups?.count ?? 0,
      uptimeHidden: nameThose(({ isUptimeShown }) => isUptimeShown !== 1),
      onlyWhenDegraded: nameThose(({ isOnlyWhenDegraded }) => isOnlyWhenDegraded === 1),
    };
  }

  /** The day of an incident that was typed in afterwards is in `created_at` (raw 18 §5). */
  private async readEvents(importId: string): Promise<IImportEventFacts> {
    const [facts] = await this.reader.readAll<IImportEventFacts>({
      sql: `WITH event AS (
    SELECT documentJson ->> 'status' AS status, documentJson ->> 'scheduled_for' AS plannedAt,
      documentJson ->> 'created_at' AS createdAt, documentJson ->> 'postmortem_published_at' AS publishedAt,
      COALESCE(documentJson ->> 'metadata', '{}') <> '{}' AS hasMetadata
    FROM importItem WHERE importId = ?1 AND kind = ?2 AND ${hasUpdatesSql}
  )
  SELECT COUNT(*) - COUNT(plannedAt) AS incidentCount,
    COUNT(CASE WHEN plannedAt IS NULL AND status NOT IN ('resolved', 'postmortem') THEN 1 END) AS openIncidentCount,
    COUNT(plannedAt) AS maintenanceCount,
    COUNT(CASE WHEN plannedAt IS NOT NULL AND status = 'scheduled' THEN 1 END) AS plannedCount,
    COUNT(CASE WHEN plannedAt IS NOT NULL AND status IN (${runningMaintenanceStatesSql}) THEN 1 END) AS runningCount,
    COUNT(CASE WHEN plannedAt IS NULL THEN publishedAt END) AS postmortemCount, COUNT(CASE WHEN hasMetadata THEN 1 END) AS metadataCount,
    MIN(COALESCE(plannedAt, createdAt)) AS oldestAt
  FROM event`,
      values: [importId, ImportItemKind.incident],
    });
    if (facts === undefined) throw new RangeError('The database gave a count without a row.');
    return facts;
  }

  private async readTemplates(importId: string): Promise<IImportTemplateFacts> {
    const [facts] = await this.reader.readAll<IImportTemplateFacts>({
      sql: `SELECT COUNT(*) AS count, COUNT(documentJson ->> 'group_id') AS inFolderCount
  FROM importItem WHERE importId = ?1 AND kind = ?2`,
      values: [importId, ImportItemKind.template],
    });
    return facts ?? { count: 0, inFolderCount: 0 };
  }

  /** Reads the names of some rows. The condition is a text of ours. */
  private async readNames(
    importId: string,
    kind: ImportItemKind,
    condition = '',
  ): Promise<string[]> {
    const rows = await this.reader.readAll<INameRow>({
      sql: `SELECT documentJson ->> 'name' AS name FROM importItem
  WHERE importId = ?1 AND kind = ?2 ${condition} ORDER BY externalId`,
      values: [importId, kind],
    });
    return rows.map(({ name }) => name);
  }

  private readPeople(importId: string): Promise<IImportPeopleRow[]> {
    return this.reader.readAll<IImportPeopleRow>({
      sql: `SELECT kind, documentJson ->> 'mode' AS mode, COUNT(*) AS count,
    COUNT(CASE WHEN documentJson ->> 'created_at' < ?2 THEN 1 END) AS oldCount,
    COUNT(documentJson ->> 'endpoint') AS endpointCount
  FROM importItem WHERE importId = ?1 AND kind IN (SELECT value FROM json_each(?3))
  GROUP BY kind, documentJson ->> 'mode' ORDER BY 1, 2`,
      values: [importId, importRules.everybodyAskedSince, JSON.stringify(peopleKinds)],
    });
  }

  private async readUptime(importId: string): Promise<IImportUptimeFacts> {
    const [facts] = await this.reader.readAll<IImportUptimeFacts>({
      sql: `SELECT COUNT(DISTINCT documentJson ->> 'componentId') AS componentCount,
    MIN(documentJson ->> 'firstDay') AS firstDay, MAX(documentJson ->> 'lastDay') AS lastDay
  FROM importItem WHERE importId = ?1 AND kind = ?2 AND documentJson ->> 'majorSeconds' IS NOT NULL`,
      values: [importId, ImportItemKind.uptime],
    });
    return facts ?? { componentCount: 0, firstDay: null, lastDay: null };
  }
}
