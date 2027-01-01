import { EventKind } from '../enums/event-kind.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { NoticeSubjectKind } from '../enums/notice-subject-kind.enum.js';
import type { IChangeText } from '../interfaces/i-change-text.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IContentWritePlan } from '../interfaces/i-content-write-plan.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import { toChangeTexts } from './change-texts.function.js';
import type { ComponentHistoryService } from './component-history.service.js';
import type { ComponentStatusService } from './component-status.service.js';
import { toKeptStatements } from './downtime-release.function.js';
import { resolveDowntimeTimeline } from './downtime-timeline.function.js';
import type { IncidentImpactService } from './incident-impact.service.js';
import { toIncidentTexts } from './incident-texts.function.js';
import { resolveIncidentTimeline } from './incident-timeline.function.js';
import { readPostmortem } from './read-postmortem.function.js';
import { toNoticeDeletion } from './notice-deletion.function.js';

/** An incident or a downtime with all that follows from its timeline. */
interface IResolvedEvent {
  kind: EventKind;
  event: IIncident;
  claims: readonly IComponentClaim[];
}

/** The columns of `incident` that an {@link IIncident} fills, in the order an insert numbers its values. */
const incidentColumns = [
  ...['id', 'pageId', 'state', 'name', 'impact', 'impactOverride', 'origin', 'isAutomatic'],
  ...['isBackfilled', 'startedAt', 'createdAt', 'updatedAt', 'publishedAt', 'monitoringAt'],
  ...['resolvedAt', 'kind', 'metadataJson'],
];

/**
 * Turns an incident or a planned downtime as it is to be into the statements that make it so (F50, design part 1 §4.3).
 *
 * @remarks
 * Whoever changes one changes its fields or its updates only. What follows from them is worked out here: its
 * state, its impact, its times, and what its components showed, in the past too.
 */
export class IncidentRecordService {
  /**
   * @param impacts - works out how bad it is.
   * @param history - changes what the components showed in the past.
   * @param statuses - ends every write with what they show now.
   */
  constructor(
    private readonly impacts: IncidentImpactService,
    private readonly history: ComponentHistoryService,
    private readonly statuses: ComponentStatusService,
  ) {}

  /**
   * Plans the write of an incident.
   *
   * @param context - the write's reader and time.
   * @param pageId - the page.
   * @param incident - the incident with its new fields and updates, the updates in the order of their times.
   * @param present - the incident as it is; `null` for a new one.
   * @returns the statements.
   */
  planIncident(
    context: IContentWriteContext,
    pageId: string,
    incident: IIncident,
    present: IIncident | null,
  ): Promise<IStatusStatement[]> {
    return this.planEvent(context, pageId, this.resolveEvent(incident), present);
  }

  /**
   * Works out all that follows from the updates of an incident, and writes nothing.
   *
   * @param incident - the incident with its fields and updates, the updates in the order of their times.
   * @returns the incident as writing it would make it.
   */
  resolveIncident(incident: IIncident): IIncident {
    return this.resolveEvent(incident).event;
  }

  /**
   * Plans the write of a planned downtime. Its impact is always that of maintenance, as in Statuspage (raw 15 §4.1).
   *
   * @param context - the write's reader and time.
   * @param pageId - the page.
   * @param downtime - the downtime with its new fields and updates, the updates in the order of their times.
   * @param present - the downtime as it is; `null` for a new one.
   * @returns the statements.
   */
  async planDowntime(
    context: IContentWriteContext,
    pageId: string,
    downtime: IDowntime,
    present: IDowntime | null,
  ): Promise<IStatusStatement[]> {
    const { claims, ...standing } = resolveDowntimeTimeline(downtime);
    const event = { ...downtime, ...standing, impact: IncidentImpact.maintenance };
    const resolved = { kind: EventKind.maintenance, event, claims };
    return [
      ...toKeptStatements(event, present, context.atMs),
      ...(await this.planEvent(context, pageId, resolved, present)),
      {
        sql: 'UPDATE incident SET scheduledFor = ?2, scheduledUntil = ?3, stepsJson = ?4 WHERE id = ?1',
        values: [event.id, event.scheduledFor, event.scheduledUntil, JSON.stringify(event.steps)],
      },
    ];
  }

  /**
   * Plans the deletion of an incident or a downtime with its updates, its components and its notices.
   *
   * @remarks
   * What the page showed stays in the components' record. A past incident was never shown while it happened: its hours are
   * there only because somebody wrote them down, so they go with it.
   *
   * @param context - the write's reader and time.
   * @param pageId - the page.
   * @param event - the incident or the downtime as it is.
   * @param windowTexts - the window of a downtime, for the change log.
   * @returns the statements, and its texts for the change log, its oldest update first.
   */
  async planDeletion(
    { reader, atMs }: IContentWriteContext,
    pageId: string,
    { id, name, state, isBackfilled, components, updates }: IIncident,
    windowTexts: readonly IChangeText[] = [],
  ): Promise<IContentWritePlan> {
    const componentIds = isBackfilled ? components.map((component) => component.id) : [];
    const { text: postmortem } = (await readPostmortem(reader, pageId, id)) ?? {};
    return {
      statements: [
        toNoticeDeletion(NoticeSubjectKind.incident, { sql: '?1', values: [id] }),
        { sql: 'DELETE FROM incident WHERE id = ?1', values: [id] },
        ...(await this.history.planClaims(reader, id, componentIds, [])),
        ...this.statuses.toSpanStatements(pageId, atMs),
      ],
      replacedTexts: [
        ...toChangeTexts({ name, state }),
        ...windowTexts,
        ...updates.flatMap(({ body, displayAt }) => toIncidentTexts({ displayAt, message: body })),
        ...toChangeTexts({ postmortem: postmortem ?? undefined }),
      ],
    };
  }

  /** @returns an incident with its state, its impact and what it claimed when. */
  private resolveEvent(incident: IIncident): IResolvedEvent {
    const { claims, saidStatuses, ...standing } = resolveIncidentTimeline(
      incident.startedAt,
      incident.updates,
    );
    const impact = this.impacts.resolveIncidentImpact(saidStatuses, standing.resolvedAt !== null);
    return { kind: EventKind.incident, event: { ...incident, ...standing, impact }, claims };
  }

  /** Plans what both kinds have in common. */
  private async planEvent(
    { reader, atMs }: IContentWriteContext,
    pageId: string,
    { kind, event, claims }: IResolvedEvent,
    present: IIncident | null,
  ): Promise<IStatusStatement[]> {
    const isPublic = event.updates.some((update) => update.isPublic);
    const changed: IIncident = {
      ...event,
      updatedAt: atMs,
      publishedAt: event.publishedAt ?? (isPublic ? atMs : null),
    };
    const componentIds = changed.components.map(({ id }) => id);
    return [
      toIncidentUpsert(pageId, kind, changed),
      ...toComponentStatements(changed),
      ...toUpdateStatements(changed, present),
      ...(await this.history.planClaims(reader, changed.id, componentIds, claims)),
      ...this.statuses.toSpanStatements(pageId, atMs),
    ];
  }
}

/** @returns the statement that writes the event's own row. What the team was told, and the downtime's columns, stay. */
function toIncidentUpsert(pageId: string, kind: EventKind, incident: IIncident): IStatusStatement {
  const places = incidentColumns.map((_, index) => `?${String(index + 1)}`).join(', ');
  const settings = incidentColumns.slice(2).map((column) => `${column} = excluded.${column}`);
  return {
    sql: `INSERT INTO incident (${incidentColumns.join(', ')}) VALUES (${places})
  ON CONFLICT (id) DO UPDATE SET ${settings.join(', ')}`,
    values: [
      ...[incident.id, pageId, incident.state, incident.name, incident.impact],
      ...[incident.impactOverride, incident.origin, Number(incident.isAutomatic)],
      ...[Number(incident.isBackfilled), incident.startedAt, incident.createdAt],
      ...[incident.updatedAt, incident.publishedAt, incident.monitoringAt, incident.resolvedAt],
      ...[kind, incident.metadataJson],
    ],
  };
}

/** @returns the statements that write what the incident says of each component. */
function toComponentStatements({ id, components }: IIncident): IStatusStatement[] {
  return [
    { sql: 'DELETE FROM incidentComponent WHERE incidentId = ?1', values: [id] },
    {
      sql: `INSERT INTO incidentComponent (incidentId, componentId, status)
  SELECT ?1, json_extract(value, '$.id'), json_extract(value, '$.status') FROM json_each(?2)`,
      values: [id, JSON.stringify(components)],
    },
  ];
}

/**
 * Writes each update that is new or not as it was, and deletes one that is not in the timeline any more: a change made
 * without the admin that a late one has made impossible.
 *
 * @remarks
 * Updates of one moment are read in the order in which they were written. So one that now comes after a new one of the same
 * moment is written anew.
 */
function toUpdateStatements(incident: IIncident, present: IIncident | null): IStatusStatement[] {
  const { id, updates } = incident;
  const presentTexts = new Map(
    present?.updates.map((update) => [update.id, JSON.stringify(update)]),
  );
  const isOvertaken = (update: IIncidentUpdate, place: number): boolean =>
    presentTexts.has(update.id) &&
    updates
      .slice(0, place)
      .some((other) => other.displayAt === update.displayAt && !presentTexts.has(other.id));
  const overtakenIds = updates.filter(isOvertaken).map((update) => update.id);
  const keptIds = new Set(updates.map((update) => update.id));
  const goneIds = [...presentTexts.keys()].filter((presentId) => !keptIds.has(presentId));
  const deletedIds = [...goneIds, ...overtakenIds];
  const deletion = {
    sql: 'DELETE FROM incidentUpdate WHERE id IN (SELECT value FROM json_each(?1))',
    values: [JSON.stringify(deletedIds)],
  };
  return [
    ...(deletedIds.length === 0 ? [] : [deletion]),
    ...updates
      .filter((update) => {
        const isAsItWas = presentTexts.get(update.id) === JSON.stringify(update);
        return !isAsItWas || overtakenIds.includes(update.id);
      })
      .map((update) => toUpdateUpsert(id, update)),
  ];
}

/** @returns the statement that writes one update. Whether people were told of it stays. */
function toUpdateUpsert(incidentId: string, update: IIncidentUpdate): IStatusStatement {
  return {
    sql: `INSERT INTO incidentUpdate (id, incidentId, state, body, displayAt, createdAt, editedAt, isPublic, componentsJson,
    isTellingWanted)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
  ON CONFLICT (id) DO UPDATE SET state = excluded.state, body = excluded.body, displayAt = excluded.displayAt, editedAt = excluded.editedAt,
    componentsJson = excluded.componentsJson, isTellingWanted = excluded.isTellingWanted`,
    values: [
      ...[update.id, incidentId, update.state, update.body, update.displayAt, update.createdAt],
      ...[update.editedAt, Number(update.isPublic), JSON.stringify(update.components)],
      Number(update.isTellingWanted),
    ],
  };
}
