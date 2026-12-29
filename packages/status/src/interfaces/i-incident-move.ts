import type { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';

/** One row of the table of moves (F50, appendix 2 §I): who may take an incident from where to where. */
export interface IIncidentMove {
  /** The states it may be in; `null` stands for an incident that does not exist yet. */
  from: ReadonlyArray<IncidentState | null>;
  /** The states it may go to. A state that is also in `from` may stay as it is, with a new text. */
  to: readonly IncidentState[];
  /** Who may do it. */
  makers: readonly ChangeActorKind[];
  /** Whether it is allowed only while no person has touched the incident. */
  isOnlyWhileAutomatic?: boolean;
  /** How long after the incident was withdrawn or resolved it is allowed; without it, always. */
  withinMs?: number;
}
