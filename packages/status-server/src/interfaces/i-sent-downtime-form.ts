import type { IDowntimeValues } from './i-downtime-values.js';

/** The form of a downtime as it came back (F50, design part 1 §4.2). */
export interface ISentDowntimeForm {
  /** What the person left in the fields. */
  values: IDowntimeValues;
  /** What they held at first. */
  seen: IDowntimeValues;
  /** The last reading of the window that the form showed; empty when it showed none. */
  readBack: string;
  /** The ids of the overlapping downtime that the form showed. */
  seenOverlapIds: readonly string[];
  /** Whether the person said that it is running now. */
  isRunning: boolean;
}
