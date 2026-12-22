/**
 * What a create-only claim write came to (F48 M17, appendix §A.1 `IAlertClaimStore.createClaim`).
 */
export enum ClaimCreateOutcome {
  /** This location created the claim: it sends the change. */
  created = 'created',
  /** A claim of that `seq` already exists: another location won and sends the change. */
  exists = 'exists',
  /** The claim could not be written, or the store cannot write create-only: the location alerts alone. */
  unavailable = 'unavailable',
}
