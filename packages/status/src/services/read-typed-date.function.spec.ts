import { describe, expect, it } from 'vitest';
import { YearlessDay } from '../enums/yearless-day.enum.js';
import { readTypedDate } from './read-typed-date.function.js';

const today = '2026-12-29';

describe('readTypedDate', () => {
  it.each([
    ['10 Jan 2027', '2027-01-10'],
    ['10 January 2027', '2027-01-10'],
    ['Jan 10, 2027', '2027-01-10'],
    ['10th Jan', '2027-01-10'],
    ['Jan 1st, 2027', '2027-01-01'],
    ['10 Jan', '2027-01-10'],
    ['Sunday 10 January 2027', '2027-01-10'],
    ['Sun, 10 Jan', '2027-01-10'],
    ['Sunday, January 10, 2027', '2027-01-10'],
    ['2027-01-10', '2027-01-10'],
    ['today', '2026-12-29'],
    ['tomorrow', '2026-12-30'],
    ['13/01/2027', '2027-01-13'],
    ['01/13/2027', '2027-01-13'],
    ['13.01.2027', '2027-01-13'],
    ['10/10/2027', '2027-10-10'],
    ['  10   JAN ,  2027 ', '2027-01-10'],
    ['TOMORROW', '2026-12-30'],
    ['12 Sep 2027', '2027-09-12'],
    ['12 Sept 2027', '2027-09-12'],
  ])('reads %j as one day', (text, day) => {
    expect(readTypedDate(text, today, 'en')).toEqual([day]);
  });

  it.each([
    ['28 Dec', '2026-12-28'],
    ['29 Dec', '2026-12-29'],
    ['30 Dec', '2025-12-30'],
    ['Mon 28 Dec', '2026-12-28'],
    ['Jan 10th', '2026-01-10'],
    ['29 Feb', '2024-02-29'],
    ['10 Jan 2027', '2027-01-10'],
    ['tomorrow', '2026-12-30'],
  ])('reads %j as the latest such day when that is asked for', (text, day) => {
    expect(readTypedDate(text, today, 'en', YearlessDay.latest)).toEqual([day]);
  });

  it('refuses a weekday that is not that of the latest such day', () => {
    // 28 December 2027 is a Tuesday, and 28 December 2026 is not.
    expect(readTypedDate('Tue 28 Dec', today, 'en')).toEqual(['2027-12-28']);
    expect(readTypedDate('Tue 28 Dec', today, 'en', YearlessDay.latest)).toEqual([]);
  });

  it.each(['10/01/2027', '10.01.2027', '10/1/2027'])('finds both days of %j', (text) => {
    expect(readTypedDate(text, today, 'en')).toEqual(['2027-01-10', '2027-10-01']);
  });

  it.each([
    '10 Jan 27',
    '10/01/27',
    '13/01/27',
    'Sunday',
    'Sun',
    '30 Feb 2027',
    '30 Feb',
    '2027-02-30',
    '29 Feb 2027',
    '31/04/2027',
    '2027-1-10',
    '13/01.2027',
    '0 Jan 2027',
    '10 Jan 0050',
    '10 Janissary 2027',
    '10 Jan 2027 22:00',
    '10 2027 Jan',
    '10',
    'Jan 2027',
    'next week',
    '',
  ])('refuses %j', (text) => {
    expect(readTypedDate(text, today, 'en')).toEqual([]);
  });

  it('refuses a weekday that does not fit the day', () => {
    expect(readTypedDate('Monday 10 January 2027', today, 'en')).toEqual([]);
    expect(readTypedDate('Mon 10 Jan', today, 'en')).toEqual([]);
    expect(readTypedDate('Someday 10 Jan 2027', today, 'en')).toEqual([]);
  });

  it('takes the next 10 January when the year is left out', () => {
    expect(readTypedDate('10 Jan', '2027-01-09', 'en')).toEqual(['2027-01-10']);
    expect(readTypedDate('10 Jan', '2027-01-10', 'en')).toEqual(['2027-01-10']);
    expect(readTypedDate('10 Jan', '2027-01-11', 'en')).toEqual(['2028-01-10']);
  });

  it('takes the next 29 February that exists', () => {
    expect(readTypedDate('29 Feb', today, 'en')).toEqual(['2028-02-29']);
    expect(readTypedDate('29 Feb', '2096-03-01', 'en')).toEqual(['2104-02-29']);
  });

  it('takes the day after the last of a month as tomorrow', () => {
    expect(readTypedDate('tomorrow', '2026-12-31', 'en')).toEqual(['2027-01-01']);
  });

  it.each([
    ['10. Januar 2027', '2027-01-10'],
    ['Sonntag, 10. Januar 2027', '2027-01-10'],
    ['So 10 Jan', '2027-01-10'],
    ['5 März 2027', '2027-03-05'],
    ['5 MÄRZ 2027', '2027-03-05'],
    ['12. Dez. 2027', '2027-12-12'],
    ['12 December 2027', '2027-12-12'],
    ['Sunday 10 Januar 2027', '2027-01-10'],
  ])('reads %j for an admin whose language is German', (text, day) => {
    expect(readTypedDate(text, today, 'de-DE')).toEqual([day]);
  });

  it('refuses German names for an admin whose language is English', () => {
    expect(readTypedDate('12 Dezember 2027', today, 'en')).toEqual([]);
    expect(readTypedDate('Sonntag 10 Jan 2027', today, 'en')).toEqual([]);
  });

  it('reads English only, not the language of the machine, for a language nobody knows', () => {
    expect(readTypedDate('10 Jan 2027', today, 'zxx')).toEqual(['2027-01-10']);
    expect(readTypedDate('12 Dezember 2027', today, 'zxx')).toEqual([]);
  });

  it('tells a month from a weekday that is written the same', () => {
    // In French "mar." is Tuesday; in English "Mar" is March.
    expect(readTypedDate('Mar 10, 2027', today, 'fr')).toEqual(['2027-03-10']);
    expect(readTypedDate('mar. 12 janv. 2027', today, 'fr')).toEqual(['2027-01-12']);
  });
});
