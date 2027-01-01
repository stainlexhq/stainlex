/** One language's SDK, built twice by the F38 suite: as released, and with the breaking rename. */
export interface IF38SdkPair {
  /** The SDK the plain config builds. */
  readonly base: string;
  /** The SDK the renamed config builds. */
  readonly head: string;
  /** The workspace `head` was built in, whose config holds the ignore rules. */
  readonly headWorkspace: string;
}
