/** A typed day as it was understood. */
export interface ITypedDayReading {
  /** The day as `YYYY-MM-DD`; `null` when nothing was typed, or nothing that can be used. */
  day: string | null;
  /** What is wrong with what was typed. */
  error?: string;
}
