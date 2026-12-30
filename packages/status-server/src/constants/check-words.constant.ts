import { StatusFeedState } from '@stainlex/monitor';

/** The words about the monitor's checks on the screen of a component (F50, design part 2 §6.3; look guide §9). */
export const checkWords = {
  title: 'Checks that watch this',
  rule: 'All of them fail: major outage. Some fail: partial outage. They are only slow: degraded performance.',
  whenItFails: 'When it fails',
  asTheRule: 'As above',
  free: 'These watch nothing yet. Tick the ones that belong here.',
  others: (count: number): string =>
    count === 1 ? '1 check of another component' : `${count} checks of other components`,
  watches: 'Watches',
  none: 'No check watches this. Only people change its status.',
  noChecks: 'The monitor has no checks yet.',
  save: 'Save the checks',
  notSaved:
    'The checks are not saved. These are the ones you ticked: look at them, then save again.',
  saveWill: 'The page does not change. The monitor is read once a minute.',
  saved: 'The checks are saved.',
  savedText: 'The monitor is read once a minute.',
  notConnectedTitle: 'No monitor is connected.',
  notConnected:
    'Write the address of its history into status.yml, as monitorHistory, and start the admin again. It is the store that the monitor itself writes to.',
  noFeedTitle: 'The monitor has not been read yet.',
  noFeed: 'It is read once a minute, and its checks are listed here then.',
  storeRule:
    'The history must be in an S3 store, a store like it, Cloud Storage or a folder. One in Cloudflare D1 has no feed to read.',
  standings: {
    [StatusFeedState.passing]: 'Passing',
    [StatusFeedState.failing]: 'Failing',
    [StatusFeedState.slow]: 'Slow',
    [StatusFeedState.skipped]: 'Cannot run',
    [StatusFeedState.notRun]: 'Did not finish',
  },
  since: (standing: string, time: string): string => `${standing} since ${time}`,
  at: (standing: string, location: string): string => `${standing} at ${location}`,
  silent: 'No news from the monitor',
  missing: 'Not in the monitor any more',
};
