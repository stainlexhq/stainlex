/** A row of `stoppedPart` (F50, design appendix §A). */
export interface IStoppedPartRow {
  /** The part, or one thing about it. */
  part: string;
  /** When the part was first found not working. */
  stoppedAt: number;
  /** 1 once the team was told. */
  isTold: number;
  /** When somebody began to tell the team, and has not confirmed it; `null` when nobody has. */
  claimedAt: number | null;
  /** Since when it works again, while the team has still to be told; `null` while it does not work. */
  backAt: number | null;
}
