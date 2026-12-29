import type { IIncidentChange } from './i-incident-change.js';
import type { IIncidentOpening } from './i-incident-opening.js';

/** What every step has. */
interface IStepBase {
  /** The components whose signals ask for it. */
  componentIds: readonly string[];
  /** The day on which it counts as an incident that was published by itself; left out when it does not count. */
  countedDay?: string;
}

/** A new draft. */
export interface IDraftOpening extends IStepBase {
  incidentId: null;
  /** Whether it is a draft only until the catch-up. */
  isWaitingForCatchUp?: boolean;
  /** What it says. */
  fields: IIncidentOpening;
}

/** A draft that is there gets another content, comes back, or is withdrawn. */
export interface IDraftChange extends IStepBase {
  /** The draft. */
  incidentId: string;
  /** What changes. */
  fields: IIncidentChange;
}

/** One change to the monitor's drafts and incidents that the states of the components ask for (F50, appendix 2 §I). */
export type DraftStep = IDraftOpening | IDraftChange;
