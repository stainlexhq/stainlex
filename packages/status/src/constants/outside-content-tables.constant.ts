/**
 * The tables that hold nothing a reader of the page could see (F50, design part 1 §4.2, appendix §A), so writing them
 * neither reads nor moves the page's revision.
 *
 * @remarks
 * Every other table is page content, or the store's own. A new table is therefore closed to `OutsideWriteService` until somebody has decided
 * that it belongs here. The change log is not here either: a row joins it only with the change it records, nothing
 * in the store changes one, and only `OutsideWriteService.deleteOldChanges` deletes them, by their age.
 */
export const outsideContentTables: ReadonlySet<string> = new Set([
  ...['lease', 'publication', 'signal', 'feedSource', 'emergencyEntry', 'rateCount', 'stoppedPart'],
  ...['member', 'memberIdentity', 'session', 'signInAttempt', 'apiToken'],
  ...['subscriber', 'subscriberComponent', 'suppression', 'notice', 'delivery', 'mailPause'],
  'mailTest',
  // What the reads found of a linked page; the line itself is content.
  'linkedPageRead',
  // What an import read and what it wrote: what comes of it on the page is content.
  ...['importItem', 'importedRow'],
]);

/**
 * The columns of page content tables that hold bookkeeping no reader of the page could see: what the team and the
 * subscribers were already told (F50, appendix §A). `OutsideWriteService` may update these columns, and no other of these
 * tables.
 */
export const outsideContentColumns: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['incident', new Set(['teamRemindersJson'])],
  ['component', new Set(['isAutomaticTold'])],
  ['incidentUpdate', new Set(['isTold'])],
]);
