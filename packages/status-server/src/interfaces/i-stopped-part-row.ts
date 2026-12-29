/** A row of `stoppedPart` (F50, design appendix §A). */
export interface IStoppedPartRow {
  /** When the part was first found not working. */
  stoppedAt: number;
  /** 1 once the team was told. */
  isTold: number;
}
