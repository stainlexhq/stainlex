/** One thing that is wrong in `status.yml`, before it is known what it switches off (F50, design appendix §B). */
export interface IStatusConfigFault {
  /** The `Status/*` code. */
  code: string;
  /** Mapping keys and sequence indexes from the file's root to the setting. */
  segments: readonly string[];
  /** What is wrong, as the rest of a sentence that starts with the setting's name. Never a value from the file. */
  problem: string;
  /** What to do, as a whole sentence. */
  remedy: string;
}
