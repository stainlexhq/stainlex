import { CheckProblem } from '@stainlex/status';

/** The words of the messages to the team about the monitor (F50, design part 2 §6.2 and §6.3). */
export const feedWords = {
  storeSubject: (store: string): string => `the feed in ${store}`,
  noFeed:
    "There is no status feed there. Is it the monitor's --history, and has a monitor of this version run since? A history in Cloudflare D1 has no feed.",
  unreadable: (reason: string): string => `It cannot be read: ${reason}`,
  locationSubject: (location: string, store: string): string =>
    `the monitor at ${location}, in ${store}`,
  quiet: (writtenAt: string): string =>
    `It has written nothing since ${writtenAt}, so its checks count as unknown. If it was taken down for good, delete its file in history/feed.`,
  clockAhead: (writtenAt: string): string =>
    `Its feed is from ${writtenAt}, which is still to come, so its checks count as unknown. Set the clock of that machine, or of this one.`,
  lastTry: (reason: string): string => ` The last try to read it failed: ${reason}`,
  checkSubject: (checkName: string): string => `the check ${checkName}`,
  checkProblems: {
    [CheckProblem.skipped]:
      'It cannot run, and the monitor skips it. Often a variable it needs is not set.',
    [CheckProblem.overdue]:
      'It has not come to an end for a long time, although the monitor works. Look at its schedule and at how long the checks take.',
    [CheckProblem.missing]:
      'The monitor does not have it any more. Take it off its component in the admin, or bring its file back.',
  },
};
