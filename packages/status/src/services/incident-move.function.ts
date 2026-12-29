import { incidentMoves } from '../constants/incident-moves.constant.js';
import type { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import { MoveRefusedException } from '../exceptions/move-refused.exception.js';
import type { IIncident } from '../interfaces/i-incident.js';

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
      move.from.includes(from) &&
      move.to.includes(to) &&
      move.makers.includes(maker) &&
      (move.isOnlyWhileAutomatic !== true || incident?.isAutomatic === true) &&
      passedMs <= (move.withinMs ?? Infinity),
  );
  if (!isAllowed) throw new MoveRefusedException(from, to);
}
