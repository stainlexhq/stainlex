import type { IClock } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';
import { TypedWindowOutcome } from '../enums/typed-window-outcome.enum.js';
import { WindowField } from '../enums/window-field.enum.js';
import { YearlessDay } from '../enums/yearless-day.enum.js';
import type { IReadWindow } from '../interfaces/i-read-window.js';
import type { ITypedMoment } from '../interfaces/i-typed-moment.js';
import type { ITypedWindow } from '../interfaces/i-typed-window.js';
import type { TypedWindowReading } from '../interfaces/i-typed-window-reading.js';
import { LocalTimeService } from './local-time.service.js';
import { TypedWindowService } from './typed-window.service.js';

function createService(now: string): TypedWindowService {
  const clock: IClock = { now: () => new Date(now) };
  return new TypedWindowService(clock, new LocalTimeService(clock));
}

function typedMoment(dateText: string, timeText: string, isSecond = false): ITypedMoment {
  return { dateText, timeText, isSecond };
}

function typedWindow(
  start: ITypedMoment,
  end: ITypedWindow['end'] = { lengthText: '1 hour' },
  zoneId = 'Europe/London',
): ITypedWindow {
  return { start, end, zoneId, language: 'en' };
}

function requireWindow(reading: TypedWindowReading): IReadWindow {
  if (reading.outcome !== TypedWindowOutcome.window) {
    throw new Error(`Expected a window, got ${JSON.stringify(reading)}`);
  }
  return reading;
}

const service = createService('2025-01-05T12:00:00.000Z');

describe('TypedWindowService', () => {
  it('reads a date, a time and a length as a window', () => {
    const window = requireWindow(service.read(typedWindow(typedMoment('10 Jan 2025', '10 pm'))));

    expect(window).toEqual({
      outcome: TypedWindowOutcome.window,
      zoneId: 'Europe/London',
      start: {
        moment: '2025-01-10T22:00:00.000Z',
        offsetMinutes: 0,
        movedForwardMinutes: 0,
        secondMoment: null,
        isSecond: false,
        isPast: false,
      },
      end: {
        moment: '2025-01-10T23:00:00.000Z',
        offsetMinutes: 0,
        movedForwardMinutes: 0,
        secondMoment: null,
        isSecond: false,
        isPast: false,
      },
    });
  });

  it('reads a day without a year as the latest one for what has happened', () => {
    const typed = typedWindow(typedMoment('28 Dec', '22:00'), typedMoment('2 Jan', '1:30'));
    const window = requireWindow(service.read({ ...typed, yearlessDay: YearlessDay.latest }));

    expect([window.start.moment, window.end.moment]).toEqual([
      '2024-12-28T22:00:00.000Z',
      '2025-01-02T01:30:00.000Z',
    ]);
  });

  it('reads one date and time where no window is asked for', () => {
    const context = {
      ...{ zoneId: 'America/New_York', language: 'en' },
      yearlessDay: YearlessDay.latest,
    };

    expect(service.readMoment(typedMoment('28 Dec', '14:12'), context)).toEqual({
      outcome: TypedWindowOutcome.moment,
      zoneId: 'America/New_York',
      at: {
        ...{ moment: '2024-12-28T19:12:00.000Z', offsetMinutes: -300, movedForwardMinutes: 0 },
        ...{ secondMoment: null, isSecond: false, isPast: true },
      },
    });
    expect(service.readMoment(typedMoment('next week', ''), context)).toEqual({
      outcome: TypedWindowOutcome.problem,
      problems: [
        {
          field: WindowField.date,
          text: '"next week" is not a date we can read. Write it like 10 Jan 2027.',
        },
        { field: WindowField.time, text: 'Write it like 22:00.' },
      ],
    });
    expect(service.readMoment(typedMoment('10/01/2024', '14:12'), context)).toMatchObject({
      outcome: TypedWindowOutcome.question,
      text: 'Which day is 10/01/2024?',
    });
    const elsewhere = { ...context, zoneId: 'Mars/Olympus' };
    expect(service.readMoment(typedMoment('28 Dec', '14:12'), elsewhere)).toMatchObject({
      problems: [{ field: WindowField.zone }],
    });
  });

  it('reads a typed end instead of a length', () => {
    const window = requireWindow(
      service.read(
        typedWindow(typedMoment('10 Jan', '22:00'), typedMoment('11 Jan', '1:30'), 'Asia/Kolkata'),
      ),
    );

    expect([window.start.moment, window.end.moment]).toEqual([
      '2025-01-10T16:30:00.000Z',
      '2025-01-10T20:00:00.000Z',
    ]);
  });

  it('takes today and tomorrow in the zone, on both sides of its midnight', () => {
    // Auckland is 13 hours ahead in January, so its midnight is 11:00 UTC.
    const readStart = (now: string, dateText: string): string =>
      requireWindow(
        createService(now).read(
          typedWindow(typedMoment(dateText, '22:00'), { lengthText: '1 hour' }, 'Pacific/Auckland'),
        ),
      ).start.moment;

    expect(readStart('2025-01-05T10:59:00.000Z', 'today')).toBe('2025-01-05T09:00:00.000Z');
    expect(readStart('2025-01-05T10:59:00.000Z', 'tomorrow')).toBe('2025-01-06T09:00:00.000Z');
    expect(readStart('2025-01-05T11:00:00.000Z', 'today')).toBe('2025-01-06T09:00:00.000Z');
    expect(readStart('2025-01-05T11:00:00.000Z', 'tomorrow')).toBe('2025-01-07T09:00:00.000Z');
  });

  it('takes the next 10 January by the day in the zone', () => {
    // 10 January 12:00 UTC is already 11 January in Auckland, and still 10 January in London.
    const now = createService('2025-01-10T12:00:00.000Z');
    const start = typedMoment('10 Jan', '22:00');
    const length = { lengthText: '1 hour' };

    expect(requireWindow(now.read(typedWindow(start))).start.moment).toBe(
      '2025-01-10T22:00:00.000Z',
    );
    expect(
      requireWindow(now.read(typedWindow(start, length, 'Pacific/Auckland'))).start.moment,
    ).toBe('2026-01-10T09:00:00.000Z');
  });

  it('says that a start is past', () => {
    const window = requireWindow(service.read(typedWindow(typedMoment('today', '11:30'))));

    expect([window.start.isPast, window.end.isPast]).toEqual([true, false]);
  });

  describe('two readings', () => {
    it('asks which day it is, with both days', () => {
      expect(service.read(typedWindow(typedMoment('10/01/2027', '22:00')))).toEqual({
        outcome: TypedWindowOutcome.question,
        field: WindowField.date,
        text: 'Which day is 10/01/2027?',
        fieldText: 'This date can be read in two ways.',
        days: [
          { day: '2027-01-10', label: '10 January 2027' },
          { day: '2027-10-01', label: '1 October 2027' },
        ],
      });
    });

    it('reads the day that was chosen', () => {
      const window = requireWindow(service.read(typedWindow(typedMoment('2025-10-01', '22:00'))));

      expect(window.start.moment).toBe('2025-10-01T21:00:00.000Z');
    });

    it('asks about the end when only the end has two readings', () => {
      const reading = service.read(
        typedWindow(typedMoment('13/01/2027', '22:00'), typedMoment('02/03/2027', '22:00')),
      );

      expect(reading).toMatchObject({
        outcome: TypedWindowOutcome.question,
        field: WindowField.endDate,
      });
    });

    it('shows what else is wrong before it asks', () => {
      expect(service.read(typedWindow(typedMoment('10/01/2027', '25:00')))).toEqual({
        outcome: TypedWindowOutcome.problem,
        problems: [
          { field: WindowField.date, text: 'This date can be read in two ways.' },
          {
            field: WindowField.time,
            text: '"25:00" is not a time we can read. Write it like 22:00.',
          },
        ],
      });
    });
  });

  describe('text that cannot be read', () => {
    it('names every field with the words to show', () => {
      const reading = service.read(
        typedWindow(typedMoment('next week', '25:00'), { lengthText: 'a while' }),
      );

      expect(reading).toEqual({
        outcome: TypedWindowOutcome.problem,
        problems: [
          {
            field: WindowField.date,
            text: '"next week" is not a date we can read. Write it like 10 Jan 2027.',
          },
          {
            field: WindowField.time,
            text: '"25:00" is not a time we can read. Write it like 22:00.',
          },
          {
            field: WindowField.length,
            text: '"a while" is not a length we can read. Write it like 1 hour.',
          },
        ],
      });
    });

    it('names the fields of a typed end', () => {
      const reading = service.read(
        typedWindow(typedMoment('10 Jan', '22:00'), typedMoment('Sunday', 'noon')),
      );

      expect(reading).toMatchObject({
        problems: [{ field: WindowField.endDate }, { field: WindowField.endTime }],
      });
    });

    it('quotes nothing when a field is empty', () => {
      expect(service.read(typedWindow(typedMoment(' ', '')))).toMatchObject({
        problems: [{ text: 'Write it like 10 Jan 2027.' }, { text: 'Write it like 22:00.' }],
      });
    });

    it('refuses an end that is not after the start', () => {
      const start = typedMoment('10 Jan', '22:00');
      const problem = {
        outcome: TypedWindowOutcome.problem,
        problems: [{ field: WindowField.endTime, text: 'The end is not after the start.' }],
      };

      expect(service.read(typedWindow(start, typedMoment('10 Jan', '21:00')))).toEqual(problem);
      expect(service.read(typedWindow(start, start))).toEqual(problem);
    });

    it('refuses a zone that does not exist', () => {
      const reading = service.read(
        typedWindow(typedMoment('10 Jan', '22:00'), { lengthText: '1 hour' }, 'Mars/Base'),
      );

      expect(reading).toEqual({
        outcome: TypedWindowOutcome.problem,
        problems: [{ field: WindowField.zone, text: '"Mars/Base" is not a time zone we know.' }],
      });
    });

    it('refuses a length that ends after the last year we can write', () => {
      expect(
        service.read(typedWindow(typedMoment('31 Dec 9999', '23:30'), { lengthText: '1 hour' })),
      ).toMatchObject({ problems: [{ field: WindowField.length }] });
    });
  });

  describe('a clock change', () => {
    it('moves a start that does not exist forward, and keeps the length', () => {
      // London 2025-03-30: 01:00 jumps to 02:00.
      const window = requireWindow(service.read(typedWindow(typedMoment('30 Mar 2025', '1:30'))));

      expect(window.start).toMatchObject({
        moment: '2025-03-30T01:30:00.000Z',
        offsetMinutes: 60,
        movedForwardMinutes: 60,
      });
      expect(window.end.moment).toBe('2025-03-30T02:30:00.000Z');
    });

    it('takes the first of a start that happens twice, and the second when it was chosen', () => {
      // London 2025-10-26: 02:00 goes back to 01:00.
      const first = requireWindow(service.read(typedWindow(typedMoment('26 Oct 2025', '1:30'))));
      const second = requireWindow(
        service.read(typedWindow(typedMoment('26 Oct 2025', '1:30', true))),
      );

      expect(first.start).toMatchObject({
        moment: '2025-10-26T00:30:00.000Z',
        secondMoment: '2025-10-26T01:30:00.000Z',
        isSecond: false,
      });
      expect(first.end).toMatchObject({ moment: '2025-10-26T01:30:00.000Z', offsetMinutes: 0 });
      expect(second.start).toMatchObject({
        moment: '2025-10-26T01:30:00.000Z',
        secondMoment: '2025-10-26T01:30:00.000Z',
        offsetMinutes: 0,
        isSecond: true,
      });
      expect(second.end.moment).toBe('2025-10-26T02:30:00.000Z');
    });

    it('does not take a second that does not exist', () => {
      const window = requireWindow(service.read(typedWindow(typedMoment('10 Jan', '22:00', true))));

      expect(window.start).toMatchObject({ moment: '2025-01-10T22:00:00.000Z', isSecond: false });
    });

    it('takes the second of an end that happens twice when the first is before the start', () => {
      const window = requireWindow(
        service.read(
          typedWindow(typedMoment('26 Oct 2025', '1:45'), typedMoment('26 Oct 2025', '1:15')),
        ),
      );

      expect([window.start.moment, window.end.moment]).toEqual([
        '2025-10-26T00:45:00.000Z',
        '2025-10-26T01:15:00.000Z',
      ]);
      expect(window.end.isSecond).toBe(true);
    });

    it('gives a window over a clock change its real length', () => {
      const window = requireWindow(
        service.read(
          typedWindow(typedMoment('30 Mar 2025', '0:30'), typedMoment('30 Mar 2025', '3:00')),
        ),
      );

      expect([window.start.moment, window.end.moment]).toEqual([
        '2025-03-30T00:30:00.000Z',
        '2025-03-30T02:00:00.000Z',
      ]);
      expect([window.start.offsetMinutes, window.end.offsetMinutes]).toEqual([0, 60]);
    });
  });
});
