import type { IStatusStore } from '@stainlex/status';

import {
  hasUpdatesSql,
  runningMaintenanceStatesSql,
} from '../constants/statuspage-open-states.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { PeopleGap } from '../enums/people-gap.enum.js';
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
import { formatDay } from './format-day.function.js';
import { toNamedThings } from './import-facts.function.js';
import { ImportLeftFactsService } from './import-left-facts.service.js';
import { readImportSource } from './import-source.function.js';
import type { ImportStagingService } from './import-staging.service.js';
import type { ImportSubscriberService } from './import-subscriber.service.js';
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

/** A component with downtime on the day of the reading, without trouble at its end. */
interface IOutageRow {
  name: string;
  /** `YYYY-MM-DD`. */
  day: string;
  /** When the last incident ended that said it was down; `null` without any, and far ahead for an open one. */
  incidentEndsAt: string | null;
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

/** @returns the outages that no incident of their day tells of, by component and day. */
function toLostOutages(rows: readonly IOutageRow[], zoneId: string | null): INamedThings {
  const days = new Intl.DateTimeFormat('en-CA', { timeZone: zoneId ?? 'UTC', dateStyle: 'short' });
  const lost = rows.filter(
    ({ day, incidentEndsAt }) =>
      incidentEndsAt === null || days.format(Date.parse(incidentEndsAt)) < day,
  );
  return toNamedThings(
    lost.map(({ day, name }) => `${name}, ${formatDay(Date.parse(day), 'UTC')}`),
  );
}

/** @returns the lists that Statuspage did not give. */
function toRefusedLists(
  lists: ReadonlyArray<IImportItem<ImportItemKind.list>>,
): readonly ImportItemKind[] {
  return (
    lists
      // Of people who were not read one line of their own says why.
      .filter(({ document }) => document.isRefused && document.gap === undefined)
      .map(({ externalId }) => externalId as ImportItemKind)
  );
}

/** @returns why the people were not read; `null` when nothing says so. */
function findPeopleGap(lists: ReadonlyArray<IImportItem<ImportItemKind.list>>): PeopleGap | null {
  return lists.map(({ document }) => document.gap).find((gap) => gap !== undefined) ?? null;
}

/**
 * Counts what an import has read (F50, design part 3 §13).
 *
 * @remarks
 * The database counts, so that the texts of a thousand incidents and the addresses of 25,000 people never leave it. It only reads.
 */
export class ImportFactsService {
  private readonly leftFacts: ImportLeftFactsService;

  /**
   * @param reader - counts the rows.
   * @param staging - reads single rows.
   * @param subscribers - counts what would become of the people.
   */
  constructor(
    private readonly reader: IStatusStore['reader'],
    private readonly staging: Pick<ImportStagingService, 'list'>,
    private readonly subscribers: Pick<ImportSubscriberService, 'count'>,
  ) {
    this.leftFacts = new ImportLeftFactsService(reader);
  }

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
      unusableNames,
      unusablePeopleCount,
      people,
      counts,
      uptime,
      outages,
      lists,
    ] = await Promise.all([
      this.readComponents(importId),
      this.readEvents(importId),
      this.readNames(importId, ImportItemKind.incident, `AND ${isDraft}`),
      this.readNames(importId, ImportItemKind.incident, `AND NOT ${hasUpdatesSql}`),
      this.readTemplates(importId),
      this.readNames(importId, ImportItemKind.metric),
      this.readNames(importId, ImportItemKind.unusableId),
      this.countUnusablePeople(importId),
      this.readPeople(importId),
      this.staging.list(importId, ImportItemKind.subscriberCounts, '', 1),
      this.readUptime(importId),
      this.readOutages(importId),
      this.staging.list(importId, ImportItemKind.list, '', 100),
    ]);
    const arrivals = await this.subscribers.count(importId);
    const counted = counts[0]?.document ?? {};
    const source = readImportSource(start.document);
    return {
      ...{ source, left: await this.leftFacts.readFacts(importId, source, lists) },
      ...{ page: page.document, zoneId: resolveImportZone(page.document.time_zone) },
      ...{ components, events, templates, people, arrivals, uptime },
      lostOutages: toLostOutages(outages, resolveImportZone(page.document.time_zone)),
      drafts: toNamedThings(draftNames),
      emptyEvents: toNamedThings(emptyNames),
      metrics: toNamedThings(metrics),
      unusableIds: toNamedThings(unusableNames),
      unconfirmedCount: countUnconfirmed(counted),
      // Those who stay behind for their id were read, and have a line of their own.
      unreadCount: Math.max(0, countUnread(counted, people) - unusablePeopleCount),
      peopleGap: findPeopleGap(lists),
      refusedLists: toRefusedLists(lists),
      endlessLists: toRefusedLists(lists.filter(({ document }) => document.isEndless === true)),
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
      COALESCE(documentJson ->> 'metadata', '{}') <> '{}' AS hasMetadata,
      documentJson ->> 'scheduled_auto_in_progress' = 1 AS isSelfStarting
    FROM importItem WHERE importId = ?1 AND kind = ?2 AND ${hasUpdatesSql}
  )
  SELECT COUNT(*) - COUNT(plannedAt) AS incidentCount,
    COUNT(CASE WHEN plannedAt IS NULL AND status NOT IN ('resolved', 'postmortem') THEN 1 END) AS openIncidentCount,
    COUNT(plannedAt) AS maintenanceCount,
    COUNT(CASE WHEN plannedAt IS NOT NULL AND status = 'scheduled' THEN 1 END) AS plannedCount,
    COUNT(CASE WHEN plannedAt IS NOT NULL AND status = 'scheduled' AND isSelfStarting THEN 1 END) AS selfStartingCount,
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

  /** @returns how many people who are subscribed there have an id that cannot be used. */
  private async countUnusablePeople(importId: string): Promise<number> {
    const [row] = await this.reader.readAll<ICountRow>({
      sql: `SELECT COUNT(*) AS count FROM importItem
  WHERE importId = ?1 AND kind = ?2 AND documentJson ->> 'kind' IN (SELECT value FROM json_each(?3))`,
      values: [importId, ImportItemKind.unusableId, JSON.stringify(peopleKinds)],
    });
    return row?.count ?? 0;
  }

  private readPeople(importId: string): Promise<IImportPeopleRow[]> {
    return this.reader.readAll<IImportPeopleRow>({
      sql: `SELECT kind, documentJson ->> 'mode' AS mode, COUNT(*) AS count,
    COUNT(documentJson ->> 'endpoint') AS endpointCount
  FROM importItem WHERE importId = ?1 AND kind IN (SELECT value FROM json_each(?2))
  GROUP BY kind, documentJson ->> 'mode' ORDER BY 1, 2`,
      values: [importId, JSON.stringify(peopleKinds)],
    });
  }

  /**
   * Reads which components had downtime on the day of the reading and have none now. While one is down, that comes over with its
   * status or its incident.
   */
  private readOutages(importId: string): Promise<IOutageRow[]> {
    return this.reader.readAll<IOutageRow>({
      sql: `SELECT component.documentJson ->> 'name' AS name, today.documentJson ->> 'firstDay' AS day, (
    SELECT MAX(COALESCE(incident.documentJson ->> 'resolved_at', '9999-12-31T00:00:00Z'))
    FROM importItem AS incident, json_each(incident.documentJson, '$.incident_updates') AS note,
      json_each(note.value, '$.affected_components') AS affected
    WHERE incident.importId = ?1 AND incident.kind = ?4
      AND affected.value ->> 'code' = component.externalId
      AND (affected.value ->> 'old_status' IN ('major_outage', 'partial_outage')
        OR affected.value ->> 'new_status' IN ('major_outage', 'partial_outage'))
  ) AS incidentEndsAt
  FROM importItem AS today JOIN importItem AS component ON component.importId = ?1 AND component.kind = ?3
    AND component.externalId = today.documentJson ->> 'componentId'
  WHERE today.importId = ?1 AND today.kind = ?2
    AND (today.documentJson ->> 'majorSeconds') + (today.documentJson ->> 'partialSeconds') > 0
    AND component.documentJson ->> 'status' NOT IN ('major_outage', 'partial_outage')
  ORDER BY component.documentJson ->> 'position', component.externalId`,
      values: [
        ...[importId, ImportItemKind.dayUnderWay],
        ...[ImportItemKind.component, ImportItemKind.incident],
      ],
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
