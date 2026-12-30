/** The right to tell the team of a part's change, which one caller has at a time (F50, design part 3 §16.1). */
export interface IStoppedPartClaim {
  /** When the part was first found not working, in milliseconds since 1970. */
  stoppedAtMs: number;
  /** When the claim was made, in milliseconds since 1970. */
  claimedAtMs: number;
  /** Whether nobody claimed this change before, so that it is logged once however often the telling is tried. */
  isFirst: boolean;
}
