import type { EmergencyFile } from './i-emergency-file.js';

/** What a change that did not fit was about, as it is now. */
export interface IConflictThing {
  /** The id of the incident, the downtime or the component. */
  id: string;
  /** Its name. */
  name: string;
  /** What it is. */
  kind: 'incident' | 'maintenance' | 'component';
}

/** A change made without the admin that waits for a person (F50, design part 1 §5.4). */
export interface IEmergencyConflict {
  /** The id of its file. */
  id: string;
  /** What it says; `null` when it cannot be read. */
  file: EmergencyFile | null;
  /** The text of one that cannot be read; empty for any other. */
  text: string;
  /** Why it did not fit, as the end of a sentence. */
  reason: string;
  /** When it was first seen, in milliseconds since 1970. */
  seenAtMs: number;
  /** Whether readers see its text in the timeline of the incident. */
  isOnPage: boolean;
  /** What it was about; `null` when the page has no such thing. */
  thing: IConflictThing | null;
}
