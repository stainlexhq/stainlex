/**
 * What replacing one object of the run history gave (F50, appendix 2 §G).
 */
export interface IObjectReplacement {
  /** `true` once written; `false` when the object changed since it was read or is written too often, and nothing was written. */
  isWritten: boolean;
  /** The revision the write gave the object; `null` when nothing was written or the store did not name it. */
  revision: string | null;
  /** `true` when the store refused it because the object is written too often, which a wait heals; absent otherwise. */
  isThrottled?: true;
}
