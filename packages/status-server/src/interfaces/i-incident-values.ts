import type { ITypedTime } from './i-typed-time.js';

/** Everything a form about an incident can hold, as its fields show it (F50, design appendix §D, screens 2 and 3). */
export interface IIncidentValues {
  /** The title. */
  name: string;
  /** The state, one of `IncidentState`. */
  state: string;
  /** The text of the update. */
  message: string;
  /** The status chosen for each component, by its id; a component that is not affected is left out. */
  statuses: ReadonlyMap<string, string>;
  /** How bad a person says it is, one of `IncidentImpact`; empty to have it worked out. */
  impact: string;
  /** When it started; for a past update, when it was posted. */
  start: ITypedTime;
  /** When it ended, for one that is over. */
  end: ITypedTime;
  /** Whether it is over already. */
  isOver: boolean;
  /** Whether subscribers are to be told; `undefined` when the form has not asked. */
  isTelling: boolean | undefined;
}
