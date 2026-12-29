import { claimingStates } from '../constants/claiming-states.constant.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';

/** The components that a change is about, from the JSON list `?1`. */
const ofComponentsSql = 'WHERE componentId IN (SELECT value FROM json_each(?1))';

/**
 * Says what a person's decision about an incident means for the failure behind it (F50, design part 2 §6.4): whoever
 * dismisses a draft, or resolves an incident while its checks still fail, waves the failure away, and no draft is made for it
 * until it is over. Whoever puts the incident on the page, or opens it again, takes that back.
 *
 * @param before - the incident as it was.
 * @param after - the incident as it is to be.
 * @returns the statements, for the write that changes the incident; none when its state stays.
 */
export function toDismissalStatements(
  before: Pick<IIncident, 'state'>,
  after: Pick<IIncident, 'state' | 'startedAt' | 'components'>,
): IStatusStatement[] {
  const { state, startedAt, components } = after;
  if (state === before.state) return [];
  const idsJson = JSON.stringify(components.map(({ id }) => id));
  if (claimingStates.includes(state)) {
    return [
      { sql: `UPDATE signal SET dismissedSince = NULL ${ofComponentsSql}`, values: [idsJson] },
    ];
  }
  // A draft that recovered is about a failure that is over. One that has begun since is another.
  const isWavedAway =
    state === IncidentState.dismissed ||
    (state === IncidentState.resolved && before.state !== IncidentState.withdrawn);
  if (!isWavedAway) return [];
  // While the checks pass again but not for long, a dismissed failure is not over; one that was resolved seems mended.
  const lastingSql =
    state === IncidentState.dismissed
      ? `state <> '${SignalState.passing}'`
      : `state = '${SignalState.failing}'`;
  return [
    {
      sql: `UPDATE signal SET dismissedSince = COALESCE(failingSince, ?2) ${ofComponentsSql} AND ${lastingSql}`,
      values: [idsJson, startedAt],
    },
  ];
}
