import type { IIncidentFormNotes } from './i-incident-form-notes.js';

/** What the typed times of an incident say (F50, look guide §8.1). */
export interface IIncidentTimesReading extends IIncidentFormNotes {
  /** When it started, in milliseconds since 1970; left out when nothing was typed or it cannot be read. */
  startedAt?: number;
  /** When it ended, in milliseconds since 1970; left out in the same way. */
  endedAt?: number;
}
