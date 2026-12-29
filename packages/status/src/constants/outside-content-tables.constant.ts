/**
 * The tables that hold nothing a reader of the page could see (F50, design part 1 §4.2, appendix §A), so writing them
 * neither reads nor moves the page's revision.
 *
 * @remarks
 * Every other table is page content. A new table is therefore closed to `OutsideWriteService` until somebody has decided
 * that it belongs here.
 */
export const outsideContentTables: ReadonlySet<string> = new Set([
  ...[
    'lease',
    'publication',
    'change',
    'signal',
    'feedSource',
    'emergencyEntry',
    'rateCount',
    'stoppedPart',
  ],
  ...['member', 'memberIdentity', 'session', 'signInAttempt', 'apiToken'],
]);
