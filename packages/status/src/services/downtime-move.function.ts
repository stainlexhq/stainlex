import { downtimeMoves } from '../constants/downtime-moves.constant.js';
import type { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import { MoveRefusedException } from '../exceptions/move-refused.exception.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IDowntimeMove } from '../interfaces/i-downtime-move.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import { isListedFor } from './incident-move.function.js';

/**
 * Refuses a move that is not in the table (F50, appendix 2 §I).
 *
 * @param maker - who asks for it.
 * @param downtime - the downtime as it is; `null` for one that does not exist yet.
 * @param from - the state the move starts from: the downtime's own, unless the move is put into its past.
 * @param to - the state to go to.
 * @throws {MoveRefusedException} when no row of the table allows it.
 */
export function assertDowntimeMoveAllowed(
  maker: ChangeActorKind,
  downtime: Pick<IDowntime, 'steps'> | null,
  [from, to]: readonly [IncidentState | null, IncidentState],
): void {
  const isAllowed = downtimeMoves.some(
    (move) => isListedFor(move, maker, [from, to]) && hasSwitchesOf(move, downtime),
  );
  if (!isAllowed) throw new MoveRefusedException(from, to);
}

/**
 * Refuses a late update after which the next one would make no sense, such as a cancellation from before the start of a
 * downtime that has begun since: a final state stays final (F50, appendix 2 §I).
 *
 * @param updates - the updates in the order of their times, the new one among them.
 * @param added - the new one.
 * @throws {MoveRefusedException} when nobody could make the next update's move from the state of the new one.
 */
export function assertNextMoveKept(
  updates: readonly IIncidentUpdate[],
  added: IIncidentUpdate,
): void {
  const next = updates[updates.indexOf(added) + 1];
  if (next === undefined) return;
  const isPossible = downtimeMoves.some(
    ({ from, to }) => from.includes(added.state) && to.includes(next.state),
  );
  if (!isPossible) throw new MoveRefusedException(added.state, next.state);
}

/** @returns whether the switches a row names stand as it says. */
function hasSwitchesOf(
  { isStartAutomatic, isEndAutomatic }: IDowntimeMove,
  downtime: Pick<IDowntime, 'steps'> | null,
): boolean {
  const { start, end } = downtime?.steps ?? {};
  return (
    (isStartAutomatic === undefined || isStartAutomatic === start?.isOn) &&
    (isEndAutomatic === undefined || isEndAutomatic === end?.isOn)
  );
}
