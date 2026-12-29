import type { ILocalTimeReading } from './i-local-time-reading.js';

/**
 * A reading that found its moment (F50, design part 2 §8.1).
 *
 * @remarks
 * Lets `LocalTimeService` use a moment it has just worked out without asking again whether there is one.
 */
export interface IResolvedLocalTime extends ILocalTimeReading {
  /** The moment as an ISO 8601 UTC string. */
  readonly moment: string;
}
