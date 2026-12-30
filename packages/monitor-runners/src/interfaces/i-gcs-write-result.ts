/**
 * What writing one Cloud Storage object gave (F48, M16 appendix §A.3).
 */
export interface IGcsWriteResult {
  /** Whether the object is now the one given. */
  isWritten: boolean;
  /** Whether the `ifGenerationMatch` precondition failed (HTTP 412), so a newer object was left in place. */
  isPreconditionFailed: boolean;
  /** Why it was not written, naming the cause and never the content; `null` once written. */
  problem: string | null;
  /** The generation the write gave the object; `null` when nothing was written or the answer did not name it. */
  generation: string | null;
  /** `true` when Cloud Storage refused it because the object was written too often (HTTP 429); absent otherwise. */
  isThrottled?: true;
}
