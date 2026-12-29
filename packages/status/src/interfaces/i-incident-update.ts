import type { ComponentStatus } from '../enums/component-status.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';

/** How an update changed what its incident says about one component (F50, appendix §A, column `componentsJson`). */
export interface IIncidentUpdateComponent {
  /** The component's id. */
  id: string;
  /** What the incident claimed before; `operational` when it claimed nothing. */
  oldStatus: ComponentStatus;
  /** What it claims from then on; `operational` when the update resolved it. */
  newStatus: ComponentStatus;
  /**
   * Whether the update's maker named it. It is false for one that is here only because the update resolved or reopened the
   * incident, so an update that comes late can still change it.
   */
  isSaid: boolean;
}

/** One entry of an incident's timeline (F50, SP-31, appendix §A, table `incidentUpdate`). */
export interface IIncidentUpdate {
  /** Its public id, 12 characters as in Statuspage. */
  id: string;
  /** The state of the incident from this update on. */
  state: IncidentState;
  /** Its text, as typed. Empty when a draft was withdrawn or dismissed. */
  body: string;
  /** The time readers see, and from which it counts, in milliseconds since 1970. */
  displayAt: number;
  /** When it was written. */
  createdAt: number;
  /** When its text or its time was changed last; `null` when never. The page then says "edited". */
  editedAt: number | null;
  /** Whether readers see it. What is said about a draft stays with the team. */
  isPublic: boolean;
  /**
   * Whether its maker wants people told of it. Nobody is told of anything before the release that can tell people, and it
   * says nothing of whether they were: that is the column `isTold`.
   */
  isTellingWanted: boolean;
  /** The components it speaks of. */
  components: readonly IIncidentUpdateComponent[];
}
