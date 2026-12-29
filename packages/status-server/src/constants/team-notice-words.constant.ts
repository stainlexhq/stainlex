import { DowntimeStep } from '@stainlex/status';

/** What each step is called. */
const steps: Record<DowntimeStep, string> = {
  [DowntimeStep.start]: 'Start',
  [DowntimeStep.end]: 'End',
};

/** What the team is told of incidents and downtime (F50, design part 2 §6.5, §7 and §8.2). */
export const teamNoticeWords = {
  steps,
  waiting: {
    title: (name: string): string => `Waiting for you: ${name}`,
    step: (step: string, time: string): string => `${step}, planned for ${time}, is not done yet.`,
    text: 'Changes that were made without the admin could not be read, so nothing happens by itself until they are. Open it to do this now.',
  },
  soon: {
    title: (name: string): string => `Downtime starts soon: ${name}`,
    window: (start: string, end: string): string => `Planned from ${start} to ${end}.`,
    automatic: 'It starts by itself.',
    byHand: 'It does not start by itself. Press "Start now" when the work begins.',
  },
  held: {
    title: (name: string): string => `The time is over, but checks still fail: ${name}`,
    text: (names: string, end: string): string => `${names} still fails. Planned to end at ${end}.`,
    textOfMany: (names: string, end: string): string =>
      `${names} still fail. Planned to end at ${end}.`,
    choice:
      'The page goes on saying "In progress" until the checks pass or you choose: give it more time, or finish it and report a problem.',
  },
  missed: {
    title: (name: string): string => `Recorded late: ${name}`,
    step: (step: string, planned: string, taken: string): string =>
      `${step}: planned for ${planned}, recorded at ${taken}.`,
    text: 'The page shows the planned times. If the work went otherwise, write an update.',
    neverStartedTitle: (name: string): string => `Ended, not confirmed: ${name}`,
    neverStarted: (end: string): string =>
      `Nobody started it, and its planned time was over at ${end}. The page says "Completed", and that the planned time is over.`,
  },
  draft: {
    title: (name: string): string => `A draft waits for you: ${name}`,
    repeatedTitle: (name: string): string => `A draft still waits for you: ${name}`,
    check: (component: string, check: string, time: string): string =>
      `${component}: the check ${check} has failed since ${time}.`,
    checks: (component: string, checks: string, time: string): string =>
      `${component}: the checks ${checks} have failed since ${time}.`,
    noCheck: (component: string, time: string): string => `${component}: failing since ${time}.`,
    choice: 'Nothing is public yet. Open the draft to publish or dismiss it.',
    dayLimit: (names: string, count: number, isOne: boolean): string =>
      `${names} ${isOne ? 'has' : 'have each'} had ${String(count)} incidents published by themselves today, so this one waits for you. After midnight, new ones are published by themselves again.`,
    catchUp:
      'Changes that were made without the admin are not read yet. It is published by itself once the changes are read, if it still fails then.',
  },
  automatic: {
    title: (name: string): string => `Published by itself: ${name}`,
    returnedTitle: (name: string): string => `Opened again by itself: ${name}`,
    resolvedTitle: (name: string): string => `Resolved by itself: ${name}`,
    choice:
      'Readers see it now. It is resolved by itself once the checks pass. If you change it, it is yours, and nothing more happens to it by itself.',
    resolvedText: (start: string, end: string): string =>
      `It was open from ${start} to ${end}. Readers see that it is over.`,
  },
  withdrawn: {
    title: (name: string): string => `Recovered before it was published: ${name}`,
    text: (start: string, end: string): string => `It failed from ${start} to ${end}.`,
    choice:
      'The draft is withdrawn, and nothing was public. Open it to publish it as a past incident, or leave it.',
  },
  passing: {
    title: (name: string): string => `All checks pass: ${name}`,
    since: (time: string): string => `They have passed since ${time}.`,
    choice: 'Readers still see the incident. Resolve it when it is over.',
  },
  open: {
    title: (length: string, name: string): string => `Open for ${length}: ${name}`,
    hours: (count: number): string => `${String(count)} hours`,
    days: (count: number): string => `${String(count)} days`,
    text: (time: string): string => `Readers were last told something at ${time}.`,
    choice: 'Post an update, or resolve it when it is over.',
  },
} as const;
