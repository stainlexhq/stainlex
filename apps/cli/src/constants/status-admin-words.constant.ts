/** The sentences that the `status` commands print when they work through the admin (F50, design appendix §C). */
export const statusAdminWords = {
  refusals: {
    adminMissing:
      'Name the admin with --admin, such as --admin https://status-admin.example.com. Is it down? Add --without-admin.',
    tellUnknown: 'Whom to email is "everyone" or "none".',
    tellNotComponent:
      'Nobody is emailed about a component without an incident. Leave --tell out, or use "status incident open".',
    backfillNeedsAdmin: 'A past incident can wait, and needs the admin. Leave --without-admin out.',
    backfillNeedsStart: 'Say when the past incident was with --started-at.',
    backfillIsOver: 'A past incident is resolved. Leave --state out.',
    draftNotNamed: (drafts: string): string => `Name the draft by its id. ${drafts}`,
    draftUnknown: (typed: string, drafts: string): string =>
      `No draft "${typed}" is waiting. ${drafts}`,
    draftsWaiting: (drafts: string): string => `Waiting now: ${drafts}.`,
    noDrafts: 'No draft is waiting.',
  },
  plainAddress: (address: string): string =>
    `warning: The API key goes to ${address} over plain http, where others on the way can read it. Use an https address.`,
  saved: (address: string): string =>
    `Saved. The admin publishes it now, and readers see it at ${address}`,
  savedOnly: (problem: string): string =>
    `Saved, but readers do not see it yet. Do not make the change again. ${problem.replace(/\p{Cc}+/gu, ' ')}`,
  savedUnseen:
    'The change is saved, but the admin did not answer when it was asked how the page looks now. Do not make the change again.',
  /** @returns whom the change is told; `null` while the admin sends no status updates. */
  told: (count: number | null | undefined): string => {
    if (count === null)
      return 'Nobody was emailed: the admin sends no status updates by email yet.';
    if (count === undefined || count === 0) return 'Nobody was emailed.';
    return count === 1
      ? '1 person is being told by email.'
      : `${count.toLocaleString('en-US')} people are being told by email.`;
  },
  dismissed:
    'Dismissed. Readers see nothing of it, and no new draft comes while the same failure goes on.',
  wouldPublish: 'Nothing was written. This draft would be published:',
  sent: (json: string): string => `With: ${json}`,
  wouldDismiss: 'Nothing was written. This draft would be dismissed:',
  noIncidents: 'The page has no incident that is open or recent.',
  since: (time: string): string => `since ${time}`,
  untilTime: (from: string, until: string): string => `${from} to ${until}`,
  address: (address: string): string => `Its page: ${address}`,
  previewAlone: 'On the server itself, name the database with --state in place of the admin.',
  backfillCanWait:
    'A past incident can be recorded only through the admin. Run the command again when it is back.',
  needsAdmin: 'This command works only through the admin. The page itself is not affected.',
  withoutAdmin: "To make the change without the admin, with the key of the page's store, run:",
  withoutAdminList: 'To read the store of the page in its place, run:',
  noStoreKnown:
    'Add --store with the address of the store of your page, because no status.yml here names it.',
  unixShell: 'In a Unix shell:',
  powerShell: 'In PowerShell:',
  oldPowerShell: String.raw`In Windows PowerShell 5.1, put a \ before each ".`,
} as const;
