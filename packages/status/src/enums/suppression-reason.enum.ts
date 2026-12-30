/** Why nobody may bring an address back but its own person (F50, appendix §A): the values of the `reason` column of `suppression`. */
export enum SuppressionReason {
  /** The person left. */
  left = 'left',
  /** The team deleted them: an owner on the screen, a key of the API, or a command on the server. */
  deleted = 'deleted',
}
