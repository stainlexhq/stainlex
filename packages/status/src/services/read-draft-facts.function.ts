import { claimingStates } from '../constants/claiming-states.constant.js';
import { finalDowntimeStates } from '../constants/downtime-moves.constant.js';
import { draftRules } from '../constants/draft-rules.constant.js';
import { comingBackMs } from '../constants/incident-moves.constant.js';
import type { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type {
  IDowntimeCover,
  IDraftComponent,
  IDraftFacts,
  IDraftIncident,
} from '../interfaces/i-draft-facts.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { componentsJsonSql } from './read-incident-list.function.js';

/** A component with its signal, as a query gives it. */
interface IComponentRow extends Omit<IDraftComponent, 'status' | 'isDismissed'> {
  dismissedSince: number | null;
}

/** An incident as a query gives it. */
interface IIncidentRow extends Omit<IDraftIncident, 'isAutomatic' | 'isReturned' | 'components'> {
  isAutomatic: 0 | 1;
  isReturned: 0 | 1;
  componentsJson: string;
}

/** @returns some states as an SQL list. */
function toSqlList(states: readonly IncidentState[]): string {
  return states.map((state) => `'${state}'`).join(', ');
}

const { draft, withdrawn, scheduled, resolved } = IncidentState;

/** The components of page `?1` that have a signal, in the page's order, each with the end of its signal's last incident. */
const componentsSql = `SELECT component.id AS componentId, component.name, signal.state, signal.failingSince,
    signal.passingSince, signal.dismissedSince, signal.incidentId, incident.resolvedAt AS lastResolvedAt
  FROM signal
  JOIN component ON component.id = signal.componentId AND component.archivedAt IS NULL
  LEFT JOIN componentGroup ON componentGroup.id = component.groupId
  LEFT JOIN incident ON incident.id = signal.incidentId AND incident.state = '${resolved}'
  WHERE component.pageId = ?1
  ORDER BY COALESCE(componentGroup.position, component.position), component.groupId, component.position, component.id`;

/** The open incidents and drafts of page `?1`, and those that were withdrawn since `?2`. */
const incidentsSql = `SELECT id, state, isAutomatic, startedAt, resolvedAt, ${componentsJsonSql},
    (SELECT max(displayAt) FROM incidentUpdate WHERE incidentId = incident.id) AS lastUpdateAt,
    EXISTS (SELECT 1 FROM incidentUpdate WHERE incidentId = incident.id AND state = '${withdrawn}') AS isReturned
  FROM incident
  WHERE pageId = ?1 AND kind = 'incident'
    AND state IN (${toSqlList([draft, withdrawn, ...claimingStates])})
    AND (state <> '${withdrawn}' OR resolvedAt >= ?2)
  ORDER BY startedAt, id`;

/**
 * The downtime of page `?1` that has begun by `?2`, or was to begin, and is not over since before `?3`. Downtime that goes on
 * after its planned end, because checks fail, explains them until that end and no longer. When somebody started it after its
 * planned end, nobody knows when it ends.
 */
const downtimesSql = `SELECT incidentComponent.componentId, incident.startedAt,
    CASE WHEN incident.resolvedAt IS NOT NULL THEN incident.resolvedAt
      WHEN incident.state = '${scheduled}' OR incident.startedAt < incident.scheduledUntil THEN incident.scheduledUntil
    END AS endsAt
  FROM incident JOIN incidentComponent ON incidentComponent.incidentId = incident.id
  WHERE incident.pageId = ?1 AND incident.kind = 'maintenance' AND incident.startedAt <= ?2
    AND (incident.state IN (${toSqlList([scheduled, ...claimingStates])})
      OR (incident.state IN (${toSqlList(finalDowntimeStates)})
        AND incident.resolvedAt > ?3 AND incident.resolvedAt > incident.startedAt))
  ORDER BY incident.startedAt, incident.id`;

/**
 * Reads all that the rule about drafts goes by (F50, design part 2 §6.4).
 *
 * @param context - the reader, the store's or a content write's own, and the time.
 * @param pageId - the page.
 * @param statuses - how bad the checks say it is, by component: that is in the feeds and not in the database.
 * @returns the facts.
 */
export async function readDraftFacts(
  { reader, atMs: nowMs }: IContentWriteContext,
  pageId: string,
  statuses: ReadonlyMap<string, ComponentStatus | null>,
): Promise<IDraftFacts> {
  const [componentRows, incidentRows] = await Promise.all([
    reader.readAll<IComponentRow>({ sql: componentsSql, values: [pageId] }),
    reader.readAll<IIncidentRow>({ sql: incidentsSql, values: [pageId, nowMs - comingBackMs] }),
  ]);
  const components = componentRows.map(({ dismissedSince, ...row }) => ({
    ...row,
    status: statuses.get(row.componentId) ?? null,
    isDismissed: dismissedSince !== null,
  }));
  const incidents = incidentRows.map(({ componentsJson, ...row }) => ({
    ...row,
    isAutomatic: row.isAutomatic === 1,
    isReturned: row.isReturned === 1,
    components: JSON.parse(componentsJson) as IClaimedStatus[],
  }));
  const downtimes = await readDowntimes(reader, pageId, components, nowMs);
  return { nowMs, components, incidents, downtimes };
}

/** @returns the downtime that can explain a failure, or in which one can have begun; nothing is read while nothing fails. */
async function readDowntimes(
  reader: IStatusReader,
  pageId: string,
  components: readonly IDraftComponent[],
  nowMs: number,
): Promise<IDowntimeCover[]> {
  const starts = components
    .filter(({ state }) => state === SignalState.failing)
    .map(({ failingSince }) => failingSince ?? nowMs);
  if (starts.length === 0) return [];
  const sinceMs = Math.min(nowMs - draftRules.afterDowntimeMs, ...starts);
  return reader.readAll<IDowntimeCover>({
    sql: downtimesSql,
    values: [pageId, nowMs, sinceMs],
  });
}
