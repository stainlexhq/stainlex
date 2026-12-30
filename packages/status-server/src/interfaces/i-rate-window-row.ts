/** When the window of a request limit began, as `rateCount` holds it. */
export interface IRateWindowRow {
  /** The time of the first request in it, in milliseconds since 1970. */
  windowStart: number;
}
