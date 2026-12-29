/** The passes a check has made in a row, the newest included. */
export interface ICheckPasses {
  /** The first one after a failure, in milliseconds since 1970; `null` when no failure is known. */
  startedAtMs: number | null;
  /** How many there are, as far as the feed tells. */
  count: number;
  /** When the newest run was. */
  newestAtMs: number;
  /** How often the check runs; `null` when that is not known. */
  intervalMs: number | null;
}
