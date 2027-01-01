/** What becomes of something in an account when it is imported (F50, design part 3 §13). */
export enum ImportOutcome {
  /** It comes over. */
  carried = 'carried',
  /** A later release has a place for it: `Status/NotYetHonoured`. */
  waiting = 'waiting',
  /** It does not come over: `Status/ImportIncomplete`. */
  left = 'left',
}
