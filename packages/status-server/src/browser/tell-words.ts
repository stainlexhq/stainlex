import { formatCount } from './format-count.js';

/** @returns a number of people, such as `1,204 people`. */
export function formatPeople(count: number): string {
  return `${formatCount(count)} ${count === 1 ? 'person' : 'people'}`;
}

/** @returns a number of people with what they do, such as `1 person is told`. */
function sayOf(count: number, one: string, many: string): string {
  return `${formatPeople(count)} ${count === 1 ? one : many}`;
}

/** @returns moments in a sentence, such as `now, at the start and at the end`. */
function joinMoments(moments: readonly string[]): string {
  return new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(moments);
}

/** Every fixed word about telling subscribers (F50, task 1796; look guide §8.2 and §9). */
export const tellWords = {
  /** The one switch. */
  label: 'Tell subscribers',
  /** @returns the one sentence. */
  willBeTold: (count: number, isOpenEnded = false): string => {
    if (isOpenEnded) {
      return count === 0
        ? 'Whoever follows the components you choose will be told.'
        : `${formatPeople(count)} will be told, and whoever follows the components you choose.`;
    }
    return count === 0 ? 'Nobody follows this yet.' : `${formatPeople(count)} will be told.`;
  },
  /** For the script, where people have chosen in too many ways to count them there. */
  uncounted: 'Whoever follows these components will be told.',
  /** The same for a component that joins a downtime. */
  uncountedJoining: 'Whoever follows the new component and has not heard of this yet will be told.',
  nobodyWill: 'Nobody will be told.',
  /** @returns what the screen says after the press. */
  beingTold: (count: number): string =>
    count === 0 ? 'Nobody follows this yet.' : sayOf(count, 'is being told.', 'are being told.'),
  nobodyIs: 'Nobody is told.',
  /** While no test email has passed. */
  off: 'Nobody is told yet, because no test email has passed.',
  andTell: (act: string, count: number): string => `${act} and tell ${formatPeople(count)}`,
  downtime: {
    /** @returns when people are told of downtime, in the order of the times. */
    willBeTold: (count: number, moments: readonly string[]): string =>
      count === 0
        ? 'Nobody follows this yet.'
        : `${formatPeople(count)} will be told ${joinMoments(moments)}.`,
    tickFirst: 'Tick a component to see how many people will be told.',
    now: 'now',
    ofNewMessage: 'of a new message',
    before: '1 hour before',
    start: 'at the start',
    end: 'at the end',
    beforeLabel: 'Before',
    isTelling: 'Tell subscribers now',
    isTellingOfMessage: 'Tell subscribers of a new message',
    isReminding: 'Remind them 1 hour before',
    isTellingStart: 'Tell subscribers',
    isTellingEnd: 'Tell subscribers',
    steps: {
      now: (count: number): string => sayOf(count, 'is told', 'are told'),
      reminded: (count: number): string => sayOf(count, 'is reminded', 'are reminded'),
      told: 'Subscribers are told.',
    },
    /** @returns what the buttons of one press tell people. */
    taps: (count: number): string => `Each press tells ${formatPeople(count)}.`,
    tapsFinish: (count: number): string => `"Finish now" tells ${formatPeople(count)}.`,
    tapsExtend: (count: number): string => `More time tells ${formatPeople(count)}.`,
    startWill: (count: number): string => `"Start now" tells ${formatPeople(count)}.`,
    cancelText: (count: number): string =>
      sayOf(count, 'gets an email that says so.', 'get an email that says so.'),
    cancelButton: (count: number): string => `Cancel it and email ${formatPeople(count)}`,
  },
  counts: {
    sent: (count: string): string => `${count} sent`,
    waiting: (count: string): string => `${count} waiting`,
    refused: (count: string): string => `${count} refused by their email provider`,
    replaced: (count: string): string => `${count} got a newer update instead`,
    dropped: (count: string): string => `${count} no longer needed`,
    expired: (count: string): string => `${count} not sent within four hours`,
    uncertain: (count: string): string => `${count} may not have arrived`,
    title: 'Status updates by email',
    nobody: 'Nobody was told.',
    noFollowers: 'Nobody followed this.',
    soon: 'About to go out.',
    overtaken: 'A newer update went out in its place.',
    reminder: 'Reminder',
  },
  /** On the form that corrects an update. */
  late: {
    label: 'Tell subscribers of this update',
    told: 'People were told of this update already. A correction is not sent again.',
    newer: 'A newer update has gone out already, so nobody is told of this one any more.',
    over: 'This is over, so nobody is told of an update from before its end.',
  },
  untold: {
    title: (count: number): string =>
      count === 1
        ? '1 update was published without the admin'
        : `${formatCount(count)} updates were published without the admin`,
    text: 'Subscribers were not told.',
    newestOnly: 'Of each incident, people get the newest update with the earlier ones below it.',
    newerSent: 'It is no news any more, so nobody is told of it.',
    tell: (count: number): string => `Tell ${formatPeople(count)}`,
    leave: 'Do not tell them',
    leaveOnly: 'Remove this note',
  },
  trouble: {
    title: 'Status updates are not going out by email.',
    /** @returns what is wrong, for the screens of incidents and downtime. */
    text: (since: string): string =>
      `Your email provider has taken nothing since ${since}. They are tried again by themselves, for four hours.`,
    link: 'More about it',
    paused: 'They wait, and are tried again by themselves for four hours.',
    lost: 'Some were not sent within four hours, and those people were not told.',
    untested: 'Some were never sent, because no test email has passed.',
    state: 'Not going out',
    lostState: 'Not sent',
  },
  automatic: {
    label: 'Tell subscribers too',
    /** @returns what the second switch does. */
    hint: (count: number): string =>
      `${count === 0 ? 'Whoever follows this component' : formatPeople(count)} will then be told by email before anybody of your team has read it.`,
    savedOn: 'Subscribers are told of it.',
    savedOff: 'Subscribers are not told of it.',
  },
} as const;
