import { FakeClock } from '@stainlex/monitor/test-support';
import { describe, expect, it } from 'vitest';

import { createCommandTimeService } from '../command-time.module.js';
import type { ICommandWindow } from '../interfaces/i-command-time.js';

const newYork = { pageZoneId: 'America/New_York', ownZoneId: 'Asia/Kolkata' };
const london = { pageZoneId: 'Europe/London', ownZoneId: 'UTC' };

/** Makes the reader; it is 10:00 in New York. */
function createTimes(
  now = '2026-12-29T15:00:00.000Z',
): ReturnType<typeof createCommandTimeService> {
  return createCommandTimeService(new FakeClock(new Date(now)));
}

/** Reads a start for an hour. */
function readStart(startText: string, zones = newYork, now?: string): ICommandWindow {
  return createTimes(now).readWindow({ startText, lengthText: '1h' }, zones);
}

describe('CommandTimeService (F50, task 1741)', () => {
  it.each([
    ['2027-01-10T22:00', '2027-01-11T03:00:00.000Z'],
    ['2027-01-10 22:00', '2027-01-11T03:00:00.000Z'],
    ['2027-01-10T22:00Z', '2027-01-10T22:00:00.000Z'],
    ['2027-01-10T22:00:00+01:00', '2027-01-10T21:00:00.000Z'],
    ['10 Jan 2027, 10 pm', '2027-01-11T03:00:00.000Z'],
    ['10 Jan 22:00', '2027-01-11T03:00:00.000Z'],
    ['tomorrow 22:00', '2026-12-31T03:00:00.000Z'],
    ['22:00', '2026-12-30T03:00:00.000Z'],
    ['now', '2026-12-29T15:00:00.000Z'],
  ])('reads %s on the clock of the page', (text, expected) => {
    expect(new Date(readStart(text).startMs).toISOString()).toBe(expected);
  });

  it('writes the time back in three zones', () => {
    expect(readStart('2027-01-10T22:00').readBack).toEqual([
      "On your clock (Asia/Kolkata): Monday 11 January 2027, 08:30 to 09:30. 03:00 UTC. 22:00 on Sunday in New York, the page's time.",
    ]);
  });

  it.each([
    ['10 Jan 2027', 'is not a date and a time'],
    ['soon', 'is not a date and a time'],
    ['30 Feb 22:00', '30 Feb'],
    ['09:00', '09:00 today has passed'],
    ['10/01/2027 22:00', 'Write 2027-01-10 for'],
  ])('refuses %s, and says what to write', (text, reason) => {
    expect(() => readStart(text)).toThrow(reason);
  });

  it('refuses a length without a unit', () => {
    expect(() => createTimes().readWindow({ startText: 'now', lengthText: '2' }, newYork)).toThrow(
      'Nothing was written.',
    );
  });

  it('takes the first of a time that comes twice, unless an offset decides', () => {
    const now = '2026-10-20T12:00:00.000Z';
    const first = readStart('2026-10-25T01:30', london, now);
    expect(new Date(first.startMs).toISOString()).toBe('2026-10-25T00:30:00.000Z');
    expect(first.readBack[1]).toContain('the second is 2026-10-25T01:30:00Z');
    const second = readStart('2026-10-25T01:30+00:00', london, now);
    expect(new Date(second.startMs).toISOString()).toBe('2026-10-25T01:30:00.000Z');
    expect(second.readBack).toHaveLength(1);
  });

  it('moves a window, and keeps its length unless there is a new one', () => {
    const present = {
      scheduledFor: Date.parse('2027-01-11T03:00:20.000Z'),
      scheduledUntil: Date.parse('2027-01-11T05:00:20.000Z'),
    };
    const move = (typed: Parameters<ReturnType<typeof createTimes>['moveWindow']>[0]): string[] => {
      const { endMs, startMs } = createTimes().moveWindow(typed, present, newYork);
      return [startMs, endMs].map((atMs) => new Date(atMs).toISOString());
    };
    expect(move({ startText: '2027-01-12T22:00' })).toEqual([
      ...['2027-01-13T03:00:00.000Z', '2027-01-13T05:00:00.000Z'],
    ]);
    expect(move({ startText: '2027-01-12T22:00', lengthText: '3h' })[1]).toBe(
      '2027-01-13T06:00:00.000Z',
    );
    expect(move({ lengthText: '30 min' })[1]).toBe('2027-01-11T03:30:20.000Z');
    expect(move({ extraText: '30m' })[1]).toBe('2027-01-11T05:30:20.000Z');
  });

  it('reads when something began, and refuses a time to come', () => {
    const { readBack, startMs } = createTimes().readPastMoment('09:30', newYork);
    expect(new Date(startMs).toISOString()).toBe('2026-12-29T14:30:00.000Z');
    expect(readBack[0]).toContain("09:30 in New York, the page's time.");
    expect(
      new Date(createTimes().readPastMoment('30 Dec 09:30', newYork).startMs).getUTCFullYear(),
    ).toBe(2025);
    expect(() => createTimes().readPastMoment('23:50', newYork)).toThrow('is still to come');
  });
});
