/** What the change log calls the steps of a restore (F50, design part 3 §16.2). */
export const restoreActions = {
  /** `status restore` put a backup in place. */
  restore: 'restore',
  /** The admin took something back from the public page that the backup did not have. */
  takeBack: 'takeBack',
  /** An owner has looked at the page, and lets the clock go on. */
  confirm: 'confirmRestore',
} as const;

/**
 * What the change log calls the id of a component of which a restore could not take back all that readers saw: a text of a
 * {@link restoreActions.takeBack}.
 */
export const lostRecordField = 'lostRecord';
