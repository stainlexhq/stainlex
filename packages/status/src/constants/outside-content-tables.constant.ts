/**
 * The tables that hold nothing a reader of the page could see (F50, design part 1 §4.2, appendix §A), so writing them
 * neither reads nor moves the page's revision.
 *
 * @remarks
 * Every other table is page content, or the store's own. A new table is therefore closed to `OutsideWriteService` until somebody has decided
 * that it belongs here. The change log is not here either: a row joins it only with the change it records, and
 * nothing in the store changes or deletes one.
 */
export const outsideContentTables: ReadonlySet<string> = new Set([
  ...['lease', 'publication', 'signal', 'feedSource', 'emergencyEntry', 'rateCount'],
  ...['member', 'memberIdentity', 'session', 'signInAttempt', 'apiToken'],
]);
