import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IDowntimeMove } from '../interfaces/i-downtime-move.js';

const { scheduled, inProgress, verifying, completed, cancelled } = IncidentState;
const { member, token, emergency, clock } = ChangeActorKind;

/** The states in which a downtime is over for good: no move leaves them. */
export const finalDowntimeStates: readonly IncidentState[] = [completed, cancelled];

/**
 * Every move a planned downtime may make (F50, appendix 2 §I). Whatever is not here is refused, and no other place names a
 * move.
 *
 * @remarks
 * `member` is a person on a screen, `token` the API, and `emergency` a file written without the admin. A change or an
 * update that leaves the state as it is counts as a move from the state to itself. Whether the clock waits because checks
 * still fail is not for the table to say.
 */
export const downtimeMoves: readonly IDowntimeMove[] = [
  {
    from: [null],
    to: [scheduled, inProgress],
    makers: [member, token, emergency, ChangeActorKind.import],
  },
  // As it was in Statuspage.
  { from: [null], to: [verifying, completed], makers: [ChangeActorKind.import] },
  { from: [scheduled], to: [scheduled], makers: [member, token, emergency] },
  { from: [inProgress], to: [inProgress], makers: [member, token, emergency] },
  { from: [verifying], to: [verifying], makers: [member, token, emergency] },
  { from: [scheduled], to: [inProgress], makers: [member, token, emergency] },
  { from: [scheduled], to: [inProgress], makers: [clock], isStartAutomatic: true },
  { from: [inProgress], to: [verifying], makers: [member, token] },
  { from: [inProgress, verifying], to: [completed], makers: [member, token, emergency] },
  { from: [inProgress, verifying], to: [completed], makers: [clock], isEndAutomatic: true },
  // It was to be started by a person, and nobody did.
  {
    ...{ from: [scheduled], to: [completed], makers: [clock] },
    ...{ isStartAutomatic: false, isEndAutomatic: true },
  },
  { from: [scheduled, inProgress, verifying], to: [cancelled], makers: [member, token, emergency] },
];
