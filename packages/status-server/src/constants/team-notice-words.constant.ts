import { DowntimeStep } from '@stainlex/status';

/** What each step is called. */
const steps: Record<DowntimeStep, string> = {
  [DowntimeStep.start]: 'Start',
  [DowntimeStep.end]: 'End',
};

/** What the team is told as time goes by (F50, design part 2 §7 and §8.2). */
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
  open: {
    title: (length: string, name: string): string => `Open for ${length}: ${name}`,
    hours: (count: number): string => `${String(count)} hours`,
    days: (count: number): string => `${String(count)} days`,
    text: (time: string): string => `Readers were last told something at ${time}.`,
    choice: 'Post an update, or resolve it when it is over.',
  },
} as const;
