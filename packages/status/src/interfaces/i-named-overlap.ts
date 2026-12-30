/** Other downtime at the same time, with the names of the components both are about. */
export interface INamedOverlap {
  /** The names, in the page's order. */
  names: readonly string[];
  /** Its planned start, in milliseconds since 1970. */
  scheduledFor: number;
  /** Its planned end. */
  scheduledUntil: number;
}

/** The form that overlaps with it: what decides whether the day has to be named. */
export interface IOverlapMoment {
  /** The start in the form, in milliseconds since 1970. */
  startMs: number;
  /** The person's zone. */
  zoneId: string;
  /** Now. */
  nowMs: number;
}
