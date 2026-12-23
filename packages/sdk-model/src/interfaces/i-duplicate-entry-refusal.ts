/**
 * Why one `deduplicate` entry is left out of a model's list, and what the user can do about it
 * (F7, M1b task 36).
 */
export interface IDuplicateEntryRefusal {
  /** `Config/NotYetHonoured` for an entry stainlex cannot read yet, `Model/NotFound` for one that names no schema. */
  code: string;
  /** Why it is left out, worded to follow "which": `names no schema`. */
  reason: string;
  /** The fix the finding offers. */
  fix: string;
  /** Maintainer text, the owner behind the refusal, which goes in the diagnostic's `detail`; absent for none. */
  detail?: string;
}
