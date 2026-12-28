/**
 * Why a Speakeasy key has no stainlex equivalent, chosen by one segment of its path.
 */
export interface ISpeakeasyKeyReason {
  /** The key segment that decides the reason, such as `fixes`. */
  segment: string;
  /** The reason, ending without a full stop. */
  reason: string;
}
