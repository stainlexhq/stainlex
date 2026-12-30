/** How the notes about who left are written and read (F50, design part 3 §16.2). */
export const leaveRecordRules = {
  /** How many are written side by side. */
  atOnce: 8,
  /** How many one run writes at most, so that it ends in time; the next minute writes the rest. */
  perRun: 800,
  /** How many are in one value of a statement: D1 takes 2 MB. */
  perStatement: 5_000,
  /** What is in the file, for whoever clears the store up. */
  text: 'Somebody left the emails of this status page. Keep this file: it stops a restored backup from writing to them.\n',
} as const;
