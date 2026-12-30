/** The sentences that `stainlex status hub` prints (F50, hub design H3.4). */
export const statusHubWords = {
  /** The states in the words of the public page, by those of the API. */
  states: {
    operational: 'Operational',
    degraded_performance: 'Degraded performance',
    partial_outage: 'Partial outage',
    major_outage: 'Major outage',
    under_maintenance: 'Under maintenance',
    open_incident: 'Open incident',
    unknown: 'No information',
  },
  linkOnly: 'Link only',
  empty:
    'The status hub lists no status page yet. Add one with "stainlex status hub add <address>".',
  added: 'Added. Readers see it on the page in about a minute.',
  nothingNew: 'Nothing to add: the status hub has all of them already.',
  wouldAdd: 'Nothing was written. These would be added:',
  alreadyListed: (addresses: string): string => `Already on the status hub: ${addresses}`,
  removed: (name: string): string => `Removed: ${name}. It leaves the page in about a minute.`,
  unknownId: (id: string): string =>
    `The status hub has no page with the id ${id}. "stainlex status hub list" shows the ids.`,
  refusals: {
    nameForOne: 'Give --name with one address only.',
    notAddable: (lines: readonly string[]): string =>
      ['These cannot be added:', ...lines.map((line) => `  ${line}`), ''].join('\n'),
    linkOnlyHelps:
      'To list a page without its state, add it by itself with --link-only. Or leave it out.',
  },
} as const;
