import type { IClock } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';
import { LocalTimeProblem } from '../enums/local-time-problem.enum.js';
import { LocalTimeService } from './local-time.service.js';

const clock: IClock = { now: () => new Date('2025-06-01T00:00:00.000Z') };
const service = new LocalTimeService(clock);

describe('LocalTimeService', () => {
  describe('a time that does not exist', () => {
    it('moves a time that does not exist forward by the jump and says so', () => {
      // London 2025-03-30: 01:00 jumps to 02:00. New York 2025-03-09: 02:00 to 03:00. Lord Howe 2025-10-05: 02:00 to 02:30.
      const london = service.readTime('2025-03-30T01:30', 'Europe/London');
      const newYork = service.readTime('2025-03-09T02:30', 'America/New_York');
      const lordHowe = service.readTime('2025-10-05T02:15', 'Australia/Lord_Howe');

      expect(london).toMatchObject({
        moment: '2025-03-30T01:30:00.000Z',
        offsetMinutes: 60,
        movedForwardMinutes: 60,
      });
      expect(newYork).toMatchObject({
        moment: '2025-03-09T07:30:00.000Z',
        offsetMinutes: -240,
        movedForwardMinutes: 60,
      });
      expect(lordHowe).toMatchObject({
        moment: '2025-10-04T15:45:00.000Z',
        offsetMinutes: 660,
        movedForwardMinutes: 30,
      });
    });

    it('leaves the hour before and the hour after the jump alone', () => {
      expect(service.readTime('2025-03-30T00:59', 'Europe/London')).toMatchObject({
        moment: '2025-03-30T00:59:00.000Z',
        offsetMinutes: 0,
        movedForwardMinutes: 0,
      });
      expect(service.readTime('2025-03-30T02:00', 'Europe/London')).toMatchObject({
        moment: '2025-03-30T01:00:00.000Z',
        offsetMinutes: 60,
        movedForwardMinutes: 0,
      });
      expect(service.readTime('2025-10-05T01:59', 'Australia/Lord_Howe')).toMatchObject({
        moment: '2025-10-04T15:29:00.000Z',
        offsetMinutes: 630,
        movedForwardMinutes: 0,
      });
      expect(service.readTime('2025-10-05T02:30', 'Australia/Lord_Howe')).toMatchObject({
        moment: '2025-10-04T15:30:00.000Z',
        offsetMinutes: 660,
        movedForwardMinutes: 0,
      });
    });
  });

  describe('a time that happens twice', () => {
    it('takes the first of a time that happens twice and offers the second', () => {
      // London 2025-10-26: 02:00 back to 01:00. New York 2025-11-02: 02:00 back to 01:00. Lord Howe 2025-04-06: 02:00 back to 01:30.
      const london = service.readTime('2025-10-26T01:30', 'Europe/London');
      const newYork = service.readTime('2025-11-02T01:30', 'America/New_York');
      const lordHowe = service.readTime('2025-04-06T01:45', 'Australia/Lord_Howe');

      expect(london).toMatchObject({
        moment: '2025-10-26T00:30:00.000Z',
        secondMoment: '2025-10-26T01:30:00.000Z',
        offsetMinutes: 60,
        movedForwardMinutes: 0,
      });
      expect(newYork).toMatchObject({
        moment: '2025-11-02T05:30:00.000Z',
        secondMoment: '2025-11-02T06:30:00.000Z',
      });
      expect(lordHowe).toMatchObject({
        moment: '2025-04-05T14:45:00.000Z',
        secondMoment: '2025-04-05T15:15:00.000Z',
      });
    });

    it('does not offer a second for the hour before and the hour after the repeat', () => {
      expect(service.readTime('2025-10-26T00:59', 'Europe/London').secondMoment).toBeNull();
      expect(service.readTime('2025-10-26T02:00', 'Europe/London')).toMatchObject({
        moment: '2025-10-26T02:00:00.000Z',
        secondMoment: null,
      });
      expect(service.readTime('2025-04-06T01:29', 'Australia/Lord_Howe').secondMoment).toBeNull();
      expect(service.readTime('2025-04-06T02:00', 'Australia/Lord_Howe').secondMoment).toBeNull();
    });

    it('lets an offset in the text decide', () => {
      const second = service.readTime('2025-10-26T01:30+00:00', 'Europe/London');
      const first = service.readTime('2025-10-26T01:30+01:00', 'Europe/London');
      const utc = service.readTime('2025-10-26T01:30Z', 'Asia/Kolkata');

      expect(second).toMatchObject({
        moment: '2025-10-26T01:30:00.000Z',
        secondMoment: null,
        movedForwardMinutes: 0,
      });
      expect(first).toMatchObject({ moment: '2025-10-26T00:30:00.000Z', secondMoment: null });
      expect(utc).toMatchObject({ moment: '2025-10-26T01:30:00.000Z', offsetMinutes: 330 });
    });
  });

  describe('a zone without a change', () => {
    it('reads the same offset on every day of the year', () => {
      expect(service.readTime('2025-01-15T09:00', 'Asia/Kolkata')).toMatchObject({
        moment: '2025-01-15T03:30:00.000Z',
        offsetMinutes: 330,
        movedForwardMinutes: 0,
        secondMoment: null,
      });
      expect(service.readTime('2025-07-15T09:00', 'Asia/Kolkata').moment).toBe(
        '2025-07-15T03:30:00.000Z',
      );
    });
  });

  describe('a window', () => {
    it('gives the right end for a window across a clock change', () => {
      const london = service.readWindow('2025-03-30T00:30', '2025-03-30T03:00', 'Europe/London');
      const newYork = service.readWindow(
        '2025-11-02T00:30',
        '2025-11-02T03:00',
        'America/New_York',
      );
      const lordHowe = service.readWindow(
        '2025-10-05T01:30',
        '2025-10-05T03:00',
        'Australia/Lord_Howe',
      );

      expect(london.problem).toBeNull();
      expect([london.start.moment, london.end.moment]).toEqual([
        '2025-03-30T00:30:00.000Z',
        '2025-03-30T02:00:00.000Z',
      ]);
      expect([london.start.offsetMinutes, london.end.offsetMinutes]).toEqual([0, 60]);
      expect([newYork.start.moment, newYork.end.moment]).toEqual([
        '2025-11-02T04:30:00.000Z',
        '2025-11-02T08:00:00.000Z',
      ]);
      expect([lordHowe.start.moment, lordHowe.end.moment]).toEqual([
        '2025-10-04T15:00:00.000Z',
        '2025-10-04T16:00:00.000Z',
      ]);
    });

    it('refuses an end that is before or at the start', () => {
      const before = service.readWindow('2025-07-15T10:00', '2025-07-15T09:00', 'Asia/Kolkata');
      const equal = service.readWindow('2025-07-15T10:00', '2025-07-15T10:00', 'Asia/Kolkata');
      const acrossChange = service.readWindow(
        '2025-10-26T01:45+00:00',
        '2025-10-26T01:15+01:00',
        'Europe/London',
      );

      expect(before.problem).toBe(LocalTimeProblem.endBeforeStart);
      expect(equal.problem).toBe(LocalTimeProblem.endBeforeStart);
      expect(acrossChange.problem).toBe(LocalTimeProblem.endBeforeStart);
    });

    it('passes on the problem of the start or the end', () => {
      expect(service.readWindow('nonsense', '2025-07-15T09:00', 'Asia/Kolkata').problem).toBe(
        LocalTimeProblem.invalidText,
      );
      expect(service.readWindow('2025-07-15T09:00', '2025-07-15T10:00', 'Mars/Base').problem).toBe(
        LocalTimeProblem.invalidZone,
      );
    });
  });

  describe('the days of a zone', () => {
    it.each([
      ['Europe/London', '2025-03-30', 23],
      ['Europe/London', '2025-10-26', 25],
      ['Australia/Lord_Howe', '2025-10-05', 23.5],
      ['Australia/Lord_Howe', '2025-04-06', 24.5],
      ['America/Havana', '2025-03-09', 23],
      ['America/Havana', '2025-11-02', 25],
    ])('cuts the day of a clock change in %s on %s', (zoneId, date, hours) => {
      const days = service.cutDaysSince(date, Date.parse(date) + 3 * 86_400_000, zoneId);

      expect(days[0]?.date).toBe(date);
      expect(((days[0]?.endsAt ?? 0) - (days[0]?.startsAt ?? 0)) / 3_600_000).toBe(hours);
      expect(days[1]?.startsAt).toBe(days[0]?.endsAt);
    });

    it('starts a day after the jump when the clocks skip midnight', () => {
      // Havana 2025-03-09: 00:00 jumps to 01:00, which is 05:00 UTC.
      const [day] = service.cutDaysSince(
        '2025-03-09',
        Date.parse('2025-03-09T20:00Z'),
        'America/Havana',
      );

      expect(day?.startsAt).toBe(Date.parse('2025-03-09T05:00Z'));
    });

    it('ends today now, and takes today from the zone', () => {
      const now = Date.parse('2025-06-10T20:30Z');

      expect(service.cutLatestDays(2, now, 'Asia/Tokyo')).toEqual([
        {
          date: '2025-06-10',
          startsAt: Date.parse('2025-06-09T15:00Z'),
          endsAt: Date.parse('2025-06-10T15:00Z'),
          lengthMs: 86_400_000,
        },
        {
          date: '2025-06-11',
          startsAt: Date.parse('2025-06-10T15:00Z'),
          endsAt: now,
          lengthMs: 86_400_000,
        },
      ]);
    });

    it('gives no day when the first date is after today', () => {
      expect(service.cutDaysSince('2025-06-12', Date.parse('2025-06-10T20:30Z'), 'UTC')).toEqual(
        [],
      );
    });
  });

  describe('the clock', () => {
    it('says whether a moment is already past', () => {
      expect(service.readTime('2025-05-31T23:59Z', 'Asia/Kolkata').isPast).toBe(true);
      expect(service.readTime('2025-06-01T00:01Z', 'Asia/Kolkata').isPast).toBe(false);
    });
  });

  describe('input that cannot be read', () => {
    it('gives a problem and no moment for an invalid zone', () => {
      expect(service.readTime('2025-07-15T09:00', 'Mars/Base')).toMatchObject({
        problem: LocalTimeProblem.invalidZone,
        moment: null,
        offsetMinutes: null,
      });
      expect(service.readTime('2025-07-15T09:00', '').problem).toBe(LocalTimeProblem.invalidZone);
    });

    it.each([
      '',
      'tomorrow',
      '2025-07-15',
      '2025-07-15 09:00',
      '2025-13-01T09:00',
      '2025-02-30T09:00',
      '2025-07-15T24:00',
      '2025-07-15T09:60',
      '2025-07-15T09:00+25:00',
      '2025-07-15T09:00+0100',
    ])('gives a problem and no moment for the text %j', (text) => {
      expect(service.readTime(text, 'Europe/London')).toMatchObject({
        problem: LocalTimeProblem.invalidText,
        moment: null,
        offsetMinutes: null,
        movedForwardMinutes: 0,
        secondMoment: null,
      });
    });
  });
});
