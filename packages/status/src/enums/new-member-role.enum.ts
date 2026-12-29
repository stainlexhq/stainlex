/**
 * The role a person gets who passes a sign-in method's rule but is not yet known (F50, design part 2 §9.3). An owner is
 * never made this way.
 */
export enum NewMemberRole {
  /** Sees everything but subscriber addresses. This is the default. */
  reader = 'reader',
  /** Also writes incidents, downtime and components. */
  editor = 'editor',
}
