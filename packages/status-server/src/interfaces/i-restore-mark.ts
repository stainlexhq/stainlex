/** That a page was restored and no owner has looked at it since (F50, design part 3 §16.2). */
export interface IRestoreMark {
  /** When it was restored, in milliseconds since 1970. */
  restoredAt: number;
  /** Whether what the public page had and the backup did not is taken back. */
  isCaughtUp: boolean;
  /** Whether everybody is taken out who left after the backup, as far as the private store knows. */
  areLeaversOut: boolean;
  /** Whether the page in it was restored before, and no owner had confirmed that either. */
  isRepeated: boolean;
}
