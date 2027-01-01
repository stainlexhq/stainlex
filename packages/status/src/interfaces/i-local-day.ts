/**
 * One calendar day of a time zone, as the moments it starts and ends (F50, design part 2 §8.4).
 *
 * @remarks
 * It is 23 or 25 hours long, or 23.5 or 24.5, when the clocks change on it. Today ends now.
 */
export interface ILocalDay {
  /** The day in the zone, as `YYYY-MM-DD`. */
  readonly date: string;
  /** Its first moment, in milliseconds since 1970. */
  readonly startsAt: number;
  /** The moment just after it, in milliseconds since 1970; now for today. */
  readonly endsAt: number;
  /** The length of the whole day in milliseconds, also of today, which is not over. */
  readonly lengthMs: number;
}
