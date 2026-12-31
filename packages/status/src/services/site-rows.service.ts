import { newestEventCount } from '../constants/newest-event-count.constant.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IEmergencyIdRow } from '../interfaces/i-emergency-id-row.js';
import type { ISiteComponentRow } from '../interfaces/i-site-component-row.js';
import type { ISiteEventComponentRow } from '../interfaces/i-site-event-component-row.js';
import type { ISiteEventRow } from '../interfaces/i-site-event-row.js';
import type { ISiteGroup } from '../interfaces/i-site-group.js';
import type { IImportedDaysRow } from '../interfaces/i-imported-days-row.js';
import type { ISiteImportedDayRow } from '../interfaces/i-site-imported-day-row.js';
import type { ISiteLinkedPageRow } from '../interfaces/i-site-linked-page-row.js';
import type { ISitePageRow } from '../interfaces/i-site-page-row.js';
import type { ISiteRows, SiteEventRows } from '../interfaces/i-site-rows.js';
import type { ISiteSpanRow } from '../interfaces/i-site-span-row.js';
import type { ISiteUpdateRow } from '../interfaces/i-site-update-row.js';
import type { ISiteWindow } from '../interfaces/i-site-window.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { joinImportedDays } from './join-imported-days.function.js';

/** How often the rows are read before giving up on a page that changes during every read. */
const maximumReads = 5;

/** The states that may be public, for a `json_each`. */
const publicStatesJson = JSON.stringify(Object.values(PublicEventState));

/** The public states in which an event is over, for a `json_each`. */
const endedStatesJson = JSON.stringify([
  PublicEventState.resolved,
  PublicEventState.completed,
  PublicEventState.cancelled,
]);

/** The columns of an {@link ISiteEventRow}. */
const eventColumns = `id, kind, state, name, COALESCE(impactOverride, impact) AS impact,
    COALESCE(publishedAt, createdAt) AS publishedAtMs, updatedAt AS updatedAtMs, startedAt AS startedAtMs,
    monitoringAt AS monitoringAtMs, resolvedAt AS resolvedAtMs, scheduledFor AS scheduledForMs,
    scheduledUntil AS scheduledUntilMs, postmortemText,
    postmortemPublishedAt AS postmortemPublishedAtMs`;

/**
 * Reads the rows the public model is made from (F50, design part 1 §5.3).
 *
 * @remarks
 * A query lets rows in by a state that is known to be public, and never keeps out the private ones: a state somebody adds
 * later stays private.
 */
export class SiteRowsService {
  /** @param reader - reads the store. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * Reads a page's rows, all of one revision.
   *
   * @param pageId - the page.
   * @param window - the 90 days.
   * @returns the rows; `null` when there is no such page.
   * @throws Error when the page changed during every read. The next pass tries again.
   */
  async readRows(pageId: string, window: ISiteWindow): Promise<ISiteRows | null> {
    for (let readCount = 0; readCount < maximumReads; readCount += 1) {
      const page = await this.readPage(pageId);
      if (page === null) return null;
      const rows = await this.readRowsOf(page, window);
      const pageAfter = await this.readPage(pageId);
      if (pageAfter?.revision === page.revision) return rows;
    }
    throw new Error('The page changed during every read of it.');
  }

  /**
   * Reads every public event there is, however old.
   *
   * @remarks
   * Most passes do not need it. A change during the read can leave the result between two revisions; that change has a
   * revision nobody has published yet, so the next pass reads everything again.
   *
   * @param rows - the page's rows for its 90 days.
   * @returns the same rows with all events.
   */
  async readHistory(rows: ISiteRows): Promise<ISiteRows> {
    const events = await this.reader.readAll<ISiteEventRow>({
      sql: `SELECT ${eventColumns} FROM incident
  WHERE pageId = ?1 AND state IN (SELECT value FROM json_each(?2))
  ORDER BY COALESCE(scheduledFor, startedAt) DESC, id`,
      values: [rows.page.id, publicStatesJson],
    });
    const eventIdsJson = JSON.stringify(events.map(({ id }) => id));
    const [eventComponents, updates] = await Promise.all([
      this.readEventComponents(eventIdsJson),
      this.readUpdates(eventIdsJson),
    ]);
    return { ...rows, events, eventComponents, updates };
  }

  /**
   * Reads one event as it is now, however old.
   *
   * @param pageId - the page.
   * @param eventId - the event.
   * @returns its rows, with every component of the page; no event when readers cannot see it.
   */
  async readEvent(pageId: string, eventId: string): Promise<SiteEventRows> {
    const eventIdsJson = JSON.stringify([eventId]);
    const [components, events, eventComponents, updates] = await Promise.all([
      this.readComponents(pageId),
      this.reader.readAll<ISiteEventRow>({
        sql: `SELECT ${eventColumns} FROM incident
  WHERE pageId = ?1 AND id = ?2 AND state IN (SELECT value FROM json_each(?3))`,
        values: [pageId, eventId, publicStatesJson],
      }),
      this.readEventComponents(eventIdsJson),
      this.readUpdates(eventIdsJson),
    ]);
    return { components, events, eventComponents, updates };
  }

  /** Reads the page's own row. */
  private async readPage(pageId: string): Promise<ISitePageRow | null> {
    const [page] = await this.reader.readAll<ISitePageRow>({
      sql: 'SELECT id, revision, name, timeZone, settingsJson FROM page WHERE id = ?1',
      values: [pageId],
    });
    return page ?? null;
  }

  /** Reads everything of a page, which may change meanwhile. */
  private async readRowsOf(page: ISitePageRow, window: ISiteWindow): Promise<ISiteRows> {
    const events = await this.readEvents(page.id, window.startMs);
    const eventIdsJson = JSON.stringify(events.map(({ id }) => id));
    const [
      groups,
      components,
      spans,
      importedDays,
      eventComponents,
      updates,
      linkedPages,
      heldEmergencyIds,
    ] = await Promise.all([
      this.readGroups(page.id),
      this.readComponents(page.id),
      this.readSpans(page.id, window.startMs),
      this.readImportedDays(page.id, window),
      this.readEventComponents(eventIdsJson),
      this.readUpdates(eventIdsJson),
      this.readLinkedPages(page.id),
      this.readHeldEmergencyIds(),
    ]);
    return {
      page,
      groups,
      components,
      spans,
      importedDays,
      events,
      eventComponents,
      updates,
      linkedPages,
      heldEmergencyIds,
    };
  }

  /** Reads the groups, empty ones included. */
  private readGroups(pageId: string): Promise<ISiteGroup[]> {
    return this.reader.readAll<ISiteGroup>({
      sql: `SELECT id, name, description, position, createdAt AS createdAtMs, updatedAt AS updatedAtMs
  FROM componentGroup WHERE pageId = ?1 ORDER BY position, id`,
      values: [pageId],
    });
  }

  /** Reads the components, archived ones last. */
  private readComponents(pageId: string): Promise<ISiteComponentRow[]> {
    return this.reader.readAll<ISiteComponentRow>({
      sql: `SELECT component.id, component.groupId, component.name, component.description, component.position,
    component.startDate, component.createdAt AS createdAtMs, component.updatedAt AS updatedAtMs, component.ownStatus,
    component.isShownOnlyWhenDegraded, component.isUptimeShown, component.archivedAt AS archivedAtMs
  FROM component LEFT JOIN componentGroup ON componentGroup.id = component.groupId
  WHERE component.pageId = ?1
  ORDER BY component.archivedAt IS NOT NULL, COALESCE(componentGroup.position, component.position), component.groupId,
    component.position, component.id`,
      values: [pageId],
    });
  }

  /** Reads what the components on the page showed in the 90 days. */
  private readSpans(pageId: string, startMs: number): Promise<ISiteSpanRow[]> {
    return this.reader.readAll<ISiteSpanRow>({
      sql: `SELECT span.componentId, span.status, span.startedAt AS startedAtMs, span.endedAt AS endedAtMs
  FROM componentStatusSpan AS span JOIN component ON component.id = span.componentId
  WHERE component.pageId = ?1 AND component.archivedAt IS NULL AND (span.endedAt IS NULL OR span.endedAt > ?2)
  ORDER BY span.componentId, span.startedAt, span.endedAt IS NULL, span.endedAt, span.id`,
      values: [pageId, startMs],
    });
  }

  /** Reads the imported days of the components on the page, those next to each other with the same downtime as one. */
  private async readImportedDays(
    pageId: string,
    { firstDay, lastDay }: ISiteWindow,
  ): Promise<ISiteImportedDayRow[]> {
    const rows = await this.reader.readAll<IImportedDaysRow>({
      sql: `SELECT imported.componentId, group_concat(day || ' ' || majorSeconds || ' ' || partialSeconds) AS daysText
  FROM componentDay AS imported JOIN component ON component.id = imported.componentId
  WHERE component.pageId = ?1 AND component.archivedAt IS NULL AND imported.day BETWEEN ?2 AND ?3
  GROUP BY imported.componentId ORDER BY imported.componentId`,
      values: [pageId, firstDay, lastDay],
    });
    return rows.flatMap(joinImportedDays);
  }

  /** Reads the events that are open or planned, those that reach into the 90 days, and the newest of all. */
  private readEvents(pageId: string, startMs: number): Promise<ISiteEventRow[]> {
    return this.reader.readAll<ISiteEventRow>({
      sql: `WITH publicEvent AS (
    SELECT *, COALESCE(scheduledFor, startedAt) AS beginsAt FROM incident
    WHERE pageId = ?1 AND state IN (SELECT value FROM json_each(?2))
  )
  SELECT ${eventColumns} FROM publicEvent
  WHERE state NOT IN (SELECT value FROM json_each(?3))
    OR MAX(startedAt, beginsAt, COALESCE(resolvedAt, 0)) >= ?4
    OR id IN (SELECT id FROM publicEvent ORDER BY beginsAt DESC, id LIMIT ?5)
  ORDER BY beginsAt DESC, id`,
      values: [pageId, publicStatesJson, endedStatesJson, startMs, newestEventCount],
    });
  }

  /** Reads what the events claim for components. */
  private readEventComponents(eventIdsJson: string): Promise<ISiteEventComponentRow[]> {
    return this.reader.readAll<ISiteEventComponentRow>({
      sql: `SELECT incidentId AS eventId, componentId, status FROM incidentComponent
  WHERE incidentId IN (SELECT value FROM json_each(?1)) ORDER BY incidentId, componentId`,
      values: [eventIdsJson],
    });
  }

  /** Reads the events' updates, the team's private notes left where they are. Of two with one time, the later written is newer. */
  private readUpdates(eventIdsJson: string): Promise<ISiteUpdateRow[]> {
    return this.reader.readAll<ISiteUpdateRow>({
      sql: `SELECT id, incidentId AS eventId, state, body AS text, displayAt AS displayAtMs, createdAt AS createdAtMs,
    editedAt AS editedAtMs, componentsJson
  FROM incidentUpdate
  WHERE incidentId IN (SELECT value FROM json_each(?1)) AND isPublic = 1
    AND state IN (SELECT value FROM json_each(?2))
  ORDER BY incidentId, displayAt DESC, rowid DESC`,
      values: [eventIdsJson, publicStatesJson],
    });
  }

  /** Reads the list of other status pages, each line with its state and the times of that, and nothing else of the reads. */
  private readLinkedPages(pageId: string): Promise<ISiteLinkedPageRow[]> {
    return this.reader.readAll<ISiteLinkedPageRow>({
      sql: `SELECT id, name, url, groupName, position, logoKey, isRead, createdAt AS createdAtMs, updatedAt AS updatedAtMs,
    state, stateSince, readAt
  FROM linkedPage LEFT JOIN linkedPageRead ON linkedPageRead.linkedPageId = linkedPage.id
  WHERE pageId = ?1 ORDER BY position, id`,
      values: [pageId],
    });
  }

  /**
   * Reads which emergency files are in the page's content. A file in conflict is only when its text joined an event: that
   * update has the file's id. Any other waits for a person, and no reader sees it.
   */
  private async readHeldEmergencyIds(): Promise<string[]> {
    const rows = await this.reader.readAll<IEmergencyIdRow>({
      sql: `SELECT id FROM emergencyEntry
  WHERE state IN ('takenIn', 'decided') OR EXISTS (
    SELECT 1 FROM incidentUpdate WHERE incidentUpdate.id = emergencyEntry.id)
  ORDER BY id`,
      values: [],
    });
    return rows.map(({ id }) => id);
  }
}
