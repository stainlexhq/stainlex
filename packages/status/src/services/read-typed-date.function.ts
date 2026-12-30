import { YearlessDay } from '../enums/yearless-day.enum.js';
import { findMonth, isWeekdayOf } from './calendar-names.function.js';

const MS_PER_DAY = 86_400_000;
/** The most years to a day without a year: 29 February, across a year such as 2100 that is no leap year. */
const longestWaitYears = 8;
/** `10/01/2027` or `10.01.2027`, with the same mark twice. */
const NUMBERS_TEXT = /^(\d{1,2})([/.])(\d{1,2})\2(\d{4})$/;
const ISO_TEXT = /^(\d{4})-(\d{2})-(\d{2})$/;
/** `10 jan 2027`, `10th jan`, or the German `10. januar`. */
const DAY_FIRST_TEXT = /^(?<day>\d{1,2})(?:st|nd|rd|th|\.)? (?<month>\S+)(?: (?<year>\d{4}))?$/;
/** `jan 10 2027`, `jan 10th`. */
const MONTH_FIRST_TEXT = /^(?<month>\S+) (?<day>\d{1,2})(?:st|nd|rd|th)?(?: (?<year>\d{4}))?$/;

/**
 * Reads a date the way people write it (F50, look guide §8.1).
 *
 * @remarks
 * Accepted: `10 Jan 2027`, `January 10, 2027`, `10th Jan` (the next one or the latest), each with the right weekday before it;
 * `2027-01-10`; `today` and `tomorrow`; numbers such as `13/01/2027`. Case, commas and extra spaces do not matter.
 *
 * @param text - what was typed.
 * @param today - the day it is in the zone of the person, as `YYYY-MM-DD`.
 * @param language - the admin's language. Names are read in it and in English.
 * @param yearlessDay - which day one without a year is.
 * @returns every day the text can mean, as `YYYY-MM-DD`: none when it is not a date, and two for `10/01/2027`, first
 *   the one with the day in front.
 */
export function readTypedDate(
  text: string,
  today: string,
  language: string,
  yearlessDay = YearlessDay.next,
): readonly string[] {
  const plain = text.toLowerCase().replaceAll(',', ' ').trim().replace(/\s+/g, ' ');
  if (plain === 'today') return [today];
  if (plain === 'tomorrow') return [toDayText(Date.parse(today) + MS_PER_DAY)];
  const iso = ISO_TEXT.exec(plain);
  if (iso) return toList(toDay(Number(iso[1]), Number(iso[2]), Number(iso[3])));
  const numbers = NUMBERS_TEXT.exec(plain);
  if (numbers) return readNumbers(Number(numbers[1]), Number(numbers[3]), Number(numbers[4]));
  return toList(readWords(plain, today, language, yearlessDay));
}

/** Reads two numbers and a year both ways round, and keeps the days that exist. */
function readNumbers(first: number, second: number, year: number): readonly string[] {
  const days = [toDay(year, second, first), toDay(year, first, second)];
  return [...new Set(days.filter((day) => day !== null))];
}

/** Reads a date with the month as a word, alone or behind a weekday that fits it. */
function readWords(
  text: string,
  today: string,
  language: string,
  yearlessDay: YearlessDay,
): string | null {
  const day = readDayAndMonth(text, today, language, yearlessDay);
  if (day !== null) return day;
  const weekdayEnd = text.indexOf(' ');
  const dayBehind = readDayAndMonth(text.slice(weekdayEnd + 1), today, language, yearlessDay);
  if (dayBehind === null) return null;
  return isWeekdayOf(text.slice(0, weekdayEnd), dayBehind, language) ? dayBehind : null;
}

/** Reads a day and a month in either order, with or without a year. */
function readDayAndMonth(
  text: string,
  today: string,
  language: string,
  yearlessDay: YearlessDay,
): string | null {
  const parts = (DAY_FIRST_TEXT.exec(text) ?? MONTH_FIRST_TEXT.exec(text))?.groups;
  if (parts === undefined) return null;
  const month = findMonth(parts.month ?? '', language);
  if (month === null) return null;
  const dayOfMonth = Number(parts.day);
  const year = parts.year;
  return year === undefined
    ? findDayWithoutYear(month, dayOfMonth, today, yearlessDay)
    : toDay(Number(year), month, dayOfMonth);
}

/** Finds the next such day or the latest one, today included. */
function findDayWithoutYear(
  month: number,
  dayOfMonth: number,
  today: string,
  yearlessDay: YearlessDay,
): string | null {
  const thisYear = Number(today.slice(0, 4));
  const isNext = yearlessDay === YearlessDay.next;
  const days = Array.from({ length: longestWaitYears + 1 }, (_, wait) =>
    toDay(thisYear + (isNext ? wait : -wait), month, dayOfMonth),
  );
  return days.find((day) => day !== null && (isNext ? day >= today : day <= today)) ?? null;
}

/** @returns the day as `YYYY-MM-DD`, or `null` when it does not exist, such as 30 February. */
function toDay(year: number, month: number, dayOfMonth: number): string | null {
  const at = new Date(Date.UTC(year, month - 1, dayOfMonth));
  const isReal =
    at.getUTCFullYear() === year &&
    at.getUTCMonth() === month - 1 &&
    at.getUTCDate() === dayOfMonth;
  return isReal ? toDayText(at.getTime()) : null;
}

/** @returns the day of a midnight in UTC, as `YYYY-MM-DD`. */
function toDayText(atMs: number): string {
  return new Date(atMs).toISOString().slice(0, 10);
}

/** @returns the day in a list, or an empty list. */
function toList(day: string | null): readonly string[] {
  return day === null ? [] : [day];
}
