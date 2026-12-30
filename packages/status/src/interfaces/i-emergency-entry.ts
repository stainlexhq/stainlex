import type { EmergencyEntryState } from '../enums/emergency-entry-state.enum.js';

/** One file of `emergency/` as the database remembers it (F50, appendix §A, table `emergencyEntry`). */
export interface IEmergencyEntryRow {
  /** The file's id. */
  id: string;
  /** What became of it. */
  state: EmergencyEntryState;
  /** Why it did not fit, as the end of a sentence; `null` when it did. */
  reason: string | null;
  /** The file; for one that cannot be read, its text as a JSON string. */
  documentJson: string;
  /** When it was first seen, in milliseconds since 1970. */
  seenAt: number;
}

/** What is asked of an entry before its file is tried. */
export interface IKnownEntryRow extends Pick<IEmergencyEntryRow, 'id' | 'state' | 'reason'> {
  /** Whether a change with the file's id was ever written. */
  isWritten: 0 | 1;
}

/** A file about one incident or downtime that was taken in before. */
export interface IEventEntryRow extends Pick<
  IEmergencyEntryRow,
  'id' | 'state' | 'reason' | 'documentJson'
> {
  /** Whether its update is in the timeline. */
  isInTimeline: 0 | 1;
}
