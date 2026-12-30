/**
 * What reading one Cloud Storage object gave (F48, M16 appendix §A.3).
 */
export interface IGcsObjectRead {
  /** The object's text; `null` when it is missing or could not be read. */
  text: string | null;
  /** The object's generation, which a write passes back as `ifGenerationMatch`; `null` when it is missing. */
  generation: string | null;
  /** Why it could not be read, naming the cause and never the content; `null` when it was read or is missing. */
  problem: string | null;
}
