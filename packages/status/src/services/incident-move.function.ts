import { incidentMoves } from '../constants/incident-moves.constant.js';
import type { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import { MoveRefusedException } from '../exceptions/move-refused.exception.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentMove } from '../interfaces/i-incident-move.js';

/**
 * Refuses a move that is not in the table (F50, appendix 2 §I).
 *
 * @param maker - who asks for it.
 * @param incident - the incident as it is; `null` for one that does not exist yet.
 * @param from - the state the move starts from: the incident's own, unless the move is put into its past.
 * @param to - the state to go to.
 * @param atMs - the time now, for a move that is allowed for a while only.
 * @throws {MoveRefusedException} when no row of the table allows it.
 */
export function assertMoveAllowed(
  maker: ChangeActorKind,
  incident: Pick<IIncident, 'isAutomatic' | 'resolvedAt'> | null,
  [from, to]: readonly [IncidentState | null, IncidentState],
  atMs: number,
): void {
  const passedMs = atMs - (incident?.resolvedAt ?? atMs);
  const isAllowed = incidentMoves.some(
    (move) =>
      isListedFor(move, maker, [from, to]) &&
      (move.isOnlyWhileAutomatic !== true || incident?.isAutomatic === true) &&
      passedMs <= (move.withinMs ?? Infinity),
  );
  if (!isAllowed) throw new MoveRefusedException(from, to);
}

/** @returns whether a row of a table of moves is about this move by this maker. What else the row asks is not looked at. */
export function isListedFor(
  row: Pick<IIncidentMove, 'from' | 'to' | 'makers'>,
  maker: ChangeActorKind,
  [from, to]: readonly [IncidentState | null, IncidentState],
): boolean {
  return row.from.includes(from) && row.to.includes(to) && row.makers.includes(maker);
}
