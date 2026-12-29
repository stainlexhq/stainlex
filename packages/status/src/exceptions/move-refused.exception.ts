import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import { ChangeRefusedException } from './change-refused.exception.js';

/**
 * Raised when an incident is asked to make a move that is not in the table of appendix 2 §I (F50).
 *
 * @remarks
 * Exit `1`. Nothing was written. The message names both states, so that it says what is wrong without the table.
 */
export class MoveRefusedException extends ChangeRefusedException {
  /**
   * @param from - the state it is in; `null` for one that does not exist yet.
   * @param to - the state it was to go to.
   */
  constructor(
    readonly from: IncidentState | null,
    readonly to: IncidentState,
  ) {
    super(ChangeRefusal.moveNotAllowed, toReasonText(from, to));
  }
}

/** @returns the reason, and what to do next. */
function toReasonText(from: IncidentState | null, to: IncidentState): string {
  const [present, next] = [from ?? '', to].map((state) => state.replaceAll('_', ' '));
  const reason =
    from === null
      ? `nothing new can start as "${next ?? ''}" this way`
      : `something that is "${present ?? ''}" cannot become "${next ?? ''}" this way`;
  return `${reason}. Look at it as it is now, and choose another state.`;
}
