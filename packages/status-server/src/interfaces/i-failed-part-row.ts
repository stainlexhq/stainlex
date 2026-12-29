/** A part of the server that does not work, as Home reads it from `stoppedPart` (F50, design appendix §A). */
export interface IFailedPartRow {
  /** The part, or one thing about it. */
  readonly part: string;
  /** Since when, in milliseconds since 1970. */
  readonly stoppedAt: number;
}
