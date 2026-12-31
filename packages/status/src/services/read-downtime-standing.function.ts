import { restoreActions } from '../constants/restore-actions.constant.js';
import { DowntimeStep } from '../enums/downtime-step.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import type { IContentWriteCondition } from '../interfaces/i-content-write-condition.js';
import type { IDowntimeStanding } from '../interfaces/i-downtime-standing.js';
import type { ITeamReminders } from '../interfaces/i-team-reminders.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { readDowntime } from './read-downtime.function.js';

/** What stands beside a downtime, as a query gives it. */
interface IStandingRow {
  isStartedByClock: 0 | 1;
  failingJson: string;
  remindersJson: string | null;
  restoredAt: number | null;
}

/** The id of a row. */
interface IIdRow {
  id: string;
}

/** The components of downtime `?1` whose checks fail now. One that has left the page is not looked at any more. */
const failingComponentsSql = `FROM incidentComponent
    JOIN component ON component.id = incidentComponent.componentId AND component.archivedAt IS NULL
    JOIN signal ON signal.componentId = component.id AND signal.state = '${SignalState.failing}'
  WHERE incidentComponent.incidentId = ?1`;

/** The states of a downtime that is not over. */
const { scheduled, inProgress, verifying } = IncidentState;
const openStatesSql = [scheduled, inProgress, verifying].map((state) => `'${state}'`).join(', ');

/**
 * Names the change that a step of the clock is. Each step happens once in the life of a downtime, so two servers that take it
 * at the same time make one change.
 *
 * @param downtimeId - the downtime.
 * @param step - the step.
 * @returns the id of the change.
 */
export function toClockChangeId(downtimeId: string, step: DowntimeStep): string {
  return `clock-${step}-${downtimeId}`;
}

/** @returns what the team was told, from the text that the database holds. */
export function parseTeamReminders(remindersJson: string | null): ITeamReminders {
  return JSON.parse(remindersJson ?? '{}') as ITeamReminders;
}

/**
 * Reads one downtime with all that the clock goes by (F50, design part 2 §8.2).
 *
 * @param reader - the store's reader, or a content write's own.
 * @param pageId - the page.
 * @param downtimeId - the downtime.
 * @returns how it stands; `null` when there is none.
 */
export async function readDowntimeStanding(
  reader: IStatusReader,
  pageId: string,
  downtimeId: string,
): Promise<IDowntimeStanding | null> {
  const downtime = await readDowntime(reader, pageId, downtimeId);
  const [row] = await reader.readAll<IStandingRow>({
    sql: `SELECT teamRemindersJson AS remindersJson, EXISTS (SELECT 1 FROM change WHERE id = ?2) AS isStartedByClock,
    (SELECT max(at) FROM change WHERE pageId = incident.pageId AND at >= scheduledFor AND action = ?3) AS restoredAt,
    (SELECT json_group_array(name) FROM (SELECT component.name ${failingComponentsSql}
      ORDER BY component.position, component.id)) AS failingJson
  FROM incident WHERE id = ?1`,
    values: [downtimeId, toClockChangeId(downtimeId, DowntimeStep.start), restoreActions.restore],
  });
  if (downtime === null || row === undefined) return null;
  const { remindersJson, failingJson, isStartedByClock, restoredAt } = row;
  return {
    downtime,
    isStartedByClock: isStartedByClock === 1,
    failingNames: JSON.parse(failingJson) as string[],
    reminders: parseTeamReminders(remindersJson),
    remindersJson,
    restoredAt,
  };
}

/**
 * Reads every downtime that is not over and whose planned start has passed: only these can have a step that is due.
 *
 * @param reader - the store's reader.
 * @param pageId - the page.
 * @param nowMs - now.
 * @returns how each stands, the one that was to start first first.
 */
export async function readBegunStandings(
  reader: IStatusReader,
  pageId: string,
  nowMs: number,
): Promise<IDowntimeStanding[]> {
  const rows = await reader.readAll<IIdRow>({
    sql: `SELECT id FROM incident
  WHERE pageId = ?1 AND kind = 'maintenance' AND state IN (${openStatesSql}) AND scheduledFor <= ?2
  ORDER BY scheduledFor, id`,
    values: [pageId, nowMs],
  });
  const standings = await Promise.all(
    rows.map(({ id }) => readDowntimeStanding(reader, pageId, id)),
  );
  return standings.filter((standing) => standing !== null);
}

/**
 * Says what must still hold of what stands outside the page content when a downtime is ended (F50, design part 1 §4.2).
 *
 * @param standing - the downtime as the decision saw it.
 * @returns that none of its components fails, and that nobody has noted anything else about it.
 */
export function toEndConditions({
  downtime: { id },
  remindersJson,
}: IDowntimeStanding): IContentWriteCondition[] {
  return [
    { sql: `NOT EXISTS (SELECT 1 ${failingComponentsSql})`, values: [id] },
    {
      sql: 'EXISTS (SELECT 1 FROM incident WHERE id = ?1 AND teamRemindersJson IS ?2)',
      values: [id, remindersJson],
    },
  ];
}
