import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { ComponentHistoryService } from './component-history.service.js';
import type { ComponentStatusService } from './component-status.service.js';
import type { IncidentImpactService } from './incident-impact.service.js';
import { resolveIncidentTimeline } from './incident-timeline.function.js';

/** The columns of `incident` that an {@link IIncident} fills, in the order an insert numbers its values. */
const incidentColumns = [
  ...['id', 'pageId', 'state', 'name', 'impact', 'impactOverride', 'origin', 'isAutomatic'],
  ...['isBackfilled', 'startedAt', 'createdAt', 'updatedAt', 'publishedAt', 'monitoringAt'],
  'resolvedAt',
];

/**
 * Turns an incident as it is to be into the statements that make it so (F50, design part 1 §4.3).
 *
 * @remarks
 * Whoever changes an incident changes its fields or its updates only. What follows from them is worked out here: its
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
  async planIncident(
    { reader, atMs }: IContentWriteContext,
    pageId: string,
    incident: IIncident,
    present: IIncident | null,
  ): Promise<IStatusStatement[]> {
    const { claims, ...standing } = resolveIncidentTimeline(incident.startedAt, incident.updates);
    const isPublic = standing.updates.some((update) => update.isPublic);
    const changed: IIncident = {
      ...incident,
      ...standing,
      impact: this.impacts.resolveImpact(standing.components.map(({ status }) => status)),
      updatedAt: atMs,
      publishedAt: incident.publishedAt ?? (isPublic ? atMs : null),
    };
    const componentIds = changed.components.map(({ id }) => id);
    return [
      toIncidentUpsert(pageId, changed),
      ...toComponentStatements(changed),
      ...toUpdateUpserts(changed, present),
      ...(await this.history.planClaims(reader, changed.id, componentIds, claims)),
      ...this.statuses.toSpanStatements(pageId, atMs),
    ];
  }
}

/** @returns the statement that writes the incident's own row. What the team was told, and the downtime's columns, stay. */
function toIncidentUpsert(pageId: string, incident: IIncident): IStatusStatement {
  const places = incidentColumns.map((_, index) => `?${String(index + 1)}`).join(', ');
  const settings = incidentColumns.slice(2).map((column) => `${column} = excluded.${column}`);
  return {
    sql: `INSERT INTO incident (${incidentColumns.join(', ')}, kind) VALUES (${places}, 'incident')
  ON CONFLICT (id) DO UPDATE SET ${settings.join(', ')}`,
    values: [
      ...[incident.id, pageId, incident.state, incident.name, incident.impact],
      ...[incident.impactOverride, incident.origin, Number(incident.isAutomatic)],
      ...[Number(incident.isBackfilled), incident.startedAt, incident.createdAt],
      ...[incident.updatedAt, incident.publishedAt, incident.monitoringAt, incident.resolvedAt],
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

/** @returns a statement for each update that is new or not as it was. */
function toUpdateUpserts(incident: IIncident, present: IIncident | null): IStatusStatement[] {
  const presentTexts = new Set(present?.updates.map((update) => JSON.stringify(update)));
  return incident.updates
    .filter((update) => !presentTexts.has(JSON.stringify(update)))
    .map((update) => toUpdateUpsert(incident.id, update));
}

/** @returns the statement that writes one update. Whether people were told of it stays. */
function toUpdateUpsert(incidentId: string, update: IIncidentUpdate): IStatusStatement {
  return {
    sql: `INSERT INTO incidentUpdate (id, incidentId, state, body, displayAt, createdAt, editedAt, isPublic, componentsJson)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
  ON CONFLICT (id) DO UPDATE SET body = excluded.body, displayAt = excluded.displayAt, editedAt = excluded.editedAt,
    componentsJson = excluded.componentsJson`,
    values: [
      ...[update.id, incidentId, update.state, update.body, update.displayAt, update.createdAt],
      ...[update.editedAt, Number(update.isPublic), JSON.stringify(update.components)],
    ],
  };
}
