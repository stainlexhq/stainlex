import type { IIncidentFormNotes } from './i-incident-form-notes.js';
import type { IIncidentValues } from './i-incident-values.js';

/** A form about an incident as it is to be drawn (F50, design part 1 §4.2). */
export interface IIncidentFormState {
  /** What the fields hold. */
  values: IIncidentValues;
  /** What they held at first, or hold on the page by now: what differs is what the person changes. */
  seen: IIncidentValues;
  /** What is said about the values. */
  notes: IIncidentFormNotes;
  /** The revision of the page the person has seen. */
  seenRevision: number;
  /** Whether somebody else came first, so that the person decides between the two versions. */
  isConflict: boolean;
}
