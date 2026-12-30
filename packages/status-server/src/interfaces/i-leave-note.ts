/** The note that somebody left, as the private store and the table `suppression` have it (F50, design part 3 §16.2). */
export interface ILeaveNote {
  /** The keyed hash of their address, which is all that is kept of them. */
  addressHash: string;
  /** When they left, in milliseconds since 1970: never before they confirmed. */
  at: number;
  /** Why nobody may bring them back: a value of `SuppressionReason`. */
  reason: string;
}
