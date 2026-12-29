import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';

/**
 * Leaves the components of a downtime that is being completed under maintenance, when they are not to be released: as a
 * status set by hand, which a person sets back (F50, design part 2 §8.2, SP-60).
 *
 * @remarks
 * A component a person has said something worse about keeps that status, and an archived one is left alone, because nobody
 * could set it back. A downtime that was over before it was put here says nothing about now.
 *
 * @param downtime - the downtime as it is to be.
 * @param present - the downtime as it is; `null` for a new one.
 * @param atMs - the time of the change.
 * @returns the statement, which comes before those of `ComponentStatusService`; none for any other change.
 */
export function toKeptStatements(
  { state, steps, components }: IDowntime,
  present: IDowntime | null,
  atMs: number,
): IStatusStatement[] {
  const isKeeping = steps.claim.doneAt !== null && !steps.release.isOn;
  const isCompleting =
    present !== null &&
    present.state !== IncidentState.completed &&
    state === IncidentState.completed;
  if (!isKeeping || !isCompleting) return [];
  return [
    {
      sql: `UPDATE component SET ownStatus = '${ComponentStatus.underMaintenance}', updatedAt = ?2
  WHERE id IN (SELECT value FROM json_each(?1)) AND ownStatus = '${ComponentStatus.operational}' AND archivedAt IS NULL`,
      values: [JSON.stringify(components.map(({ id }) => id)), atMs],
    },
  ];
}
