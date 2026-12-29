import type { IClock } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { TypedWindowOutcome } from '../enums/typed-window-outcome.enum.js';
import type { IWindowMoment } from '../interfaces/i-window-moment.js';
import { describeRepeatedTime, describeSkippedTime } from './describe-clock-change.function.js';
import { LocalTimeService } from './local-time.service.js';
import { TypedWindowService } from './typed-window.service.js';

const clock: IClock = { now: () => new Date('2025-01-05T12:00:00.000Z') };
const windows = new TypedWindowService(clock, new LocalTimeService(clock));

/** Reads one typed start. */
function readStart(dateText: string, timeText: string, zoneId: string): IWindowMoment {
  const typed = { dateText, timeText, isSecond: false };
  const reading = windows.readMoment(typed, { zoneId, language: 'en' });
  if (reading.outcome !== TypedWindowOutcome.moment) throw new Error(JSON.stringify(reading));
  return reading.at;
}

/** What is said about the three starts that do not exist. */
const skippedWords = new Map([
  [
    'Europe/London',
    {
      title: '01:30 does not exist on 30 March.',
      text: 'The clocks go from 01:00 to 02:00 that night, so the start moved to 02:30.',
    },
  ],
  [
    'America/New_York',
    {
      title: '02:00 does not exist on 9 March.',
      text: 'The clocks go from 02:00 to 03:00 that night, so the start moved to 03:00.',
    },
  ],
  [
    'Australia/Lord_Howe',
    {
      title: '02:29 does not exist on 5 October.',
      text: 'The clocks go from 02:00 to 02:30 that night, so the start moved to 02:59.',
    },
  ],
]);

describe('describeSkippedTime', () => {
  it.each([
    ['30 Mar 2025', '1:30', 'Europe/London'],
    ['9 Mar 2025', '2:00', 'America/New_York'],
    ['5 Oct 2025', '2:29', 'Australia/Lord_Howe'],
  ])('says where a start on %s at %s in %s went', (day, time, zoneId) => {
    const start = readStart(day, time, zoneId);
    expect(describeSkippedTime(start, zoneId, 'en')).toEqual(skippedWords.get(zoneId));
  });

  it('says nothing about a time that exists', () => {
    const start = readStart('10 Jan 2025', '22:00', 'Europe/London');
    expect(describeSkippedTime(start, 'Europe/London', 'en')).toBeNull();
    expect(describeRepeatedTime(start, 'Europe/London', 'en')).toBeNull();
  });
});

describe('describeRepeatedTime', () => {
  it('asks which one of a time that happens twice', () => {
    const start = readStart('26 Oct 2025', '1:30', 'Europe/London');
    expect(describeRepeatedTime(start, 'Europe/London', 'en')).toEqual({
      question: '01:30 happens twice on 26 October. Which one?',
      first: 'The first 01:30, before the clocks go back',
      second: 'The second 01:30, an hour later',
    });
    const lordHowe = readStart('6 Apr 2025', '1:45', 'Australia/Lord_Howe');
    expect(describeRepeatedTime(lordHowe, 'Australia/Lord_Howe', 'en')?.second).toBe(
      'The second 01:45, 30 minutes later',
    );
  });
});
