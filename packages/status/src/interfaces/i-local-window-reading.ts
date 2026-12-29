import type { LocalTimeProblem } from '../enums/local-time-problem.enum.js';
import type { ILocalTimeReading } from './i-local-time-reading.js';

/**
 * What `LocalTimeService.readWindow` made of a typed start and end (F50, design part 2 §8.1).
 *
 * @remarks
 * `start` and `end` are each read in the same zone, so a window across a clock change shows both offsets.
 */
export interface ILocalWindowReading {
  /** The first problem found, in the order start, end, then the order of the two; `null` when the window was read. */
  readonly problem: LocalTimeProblem | null;
  /** The start, read on its own. */
  readonly start: ILocalTimeReading;
  /** The end, read on its own. */
  readonly end: ILocalTimeReading;
}
