import type { IDowntimeOverlap, IDowntimeWindowReading } from '@stainlex/status';

/** What the form of a downtime says about the values in it (F50, look guide §8.1; design part 2 §8.1, point 4). */
export interface IDowntimeCheck {
  /** How the window was read. */
  reading: IDowntimeWindowReading;
  /** What is wrong, by the name of the field; empty in a form that nobody has sent. */
  errors: ReadonlyMap<string, string>;
  /** Other downtime on the same components at the same time. */
  overlaps: readonly IDowntimeOverlap[];
  /** Whether new downtime starts in the past and ends in the future, so that it may be running. */
  isPerhapsRunning: boolean;
  /** Whether the person has not seen yet how the window was read. */
  isTimeAsked: boolean;
  /** Whether something has to be answered before the form can be done. */
  isHeld: boolean;
}
