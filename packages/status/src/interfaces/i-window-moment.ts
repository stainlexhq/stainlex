/** The start or the end of a window that was read (F50, design part 2 §8.1, point 4). */
export interface IWindowMoment {
  /** The moment, as an ISO 8601 UTC string. */
  readonly moment: string;
  /** The offset from UTC at the moment in the zone it was typed in, in minutes (east is positive). */
  readonly offsetMinutes: number;
  /** How many minutes the time was moved forward because it does not exist in the zone; `0` when it was not. */
  readonly movedForwardMinutes: number;
  /** The second of a time that happens twice, as an ISO 8601 UTC string, or `null` when it happens once. */
  readonly secondMoment: string | null;
  /** Whether `moment` is that second one. */
  readonly isSecond: boolean;
  /** Whether the moment is before the clock's now. */
  readonly isPast: boolean;
}
