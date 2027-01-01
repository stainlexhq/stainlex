/** What an import does with one row (F50, design part 3 §13). */
export enum ImportDecision {
  /** It is missing, and is added. */
  add = 'add',
  /** An import wrote it, nobody has changed it here since, and the old page has something else now. */
  refresh = 'refresh',
  /** It is as the old page has it, but no import wrote that: only this is noted. */
  note = 'note',
  /** Nothing has changed. */
  leave = 'leave',
  /** Somebody made or changed it here, so it stays, and is named. */
  keep = 'keep',
  /** Somebody deleted it here, so it does not come back. */
  stayAway = 'stayAway',
}
