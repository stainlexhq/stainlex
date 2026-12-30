import type { LocalTimeProblem } from '../enums/local-time-problem.enum.js';

/**
 * What `LocalTimeService.readTime` made of a typed time (F50, design part 2 §8.1, point 4).
 *
 * @remarks
 * `problem` and `moment` exclude each other: when `problem` is set every other field is empty or zero.
 */
export interface ILocalTimeReading {
  /** What is wrong with the input, or `null` when it was read. */
  readonly problem: LocalTimeProblem | null;
  /** The moment as an ISO 8601 UTC string, or `null` with a problem. */
  readonly moment: string | null;
  /** The zone's offset from UTC at the moment, in minutes (east is positive), or `null` with a problem. */
  readonly offsetMinutes: number | null;
  /** How many minutes the time was moved forward because it does not exist in the zone; `0` when it was not. */
  readonly movedForwardMinutes: number;
  /** The second of a time that happens twice, as an ISO 8601 UTC string, or `null` when it happens once. */
  readonly secondMoment: string | null;
  /** Whether the moment is before the clock's now. */
  readonly isPast: boolean;
}
