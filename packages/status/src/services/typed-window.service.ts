import type { IClock } from '@stainlex/writer-kit';
import { TypedWindowOutcome } from '../enums/typed-window-outcome.enum.js';
import { WindowField } from '../enums/window-field.enum.js';
import type { IDateTimeWords } from '../interfaces/i-date-time-words.js';
import type { ILocalTimeReading } from '../interfaces/i-local-time-reading.js';
import type { IPossibleDay } from '../interfaces/i-possible-day.js';
import type { IReadMomentFields } from '../interfaces/i-read-moment-fields.js';
import type { ITypedMoment } from '../interfaces/i-typed-moment.js';
import type { TypedMomentReading } from '../interfaces/i-typed-moment-reading.js';
import type { ITypedWindow } from '../interfaces/i-typed-window.js';
import type { ITypedWindowContext } from '../interfaces/i-typed-window-context.js';
import type { TypedWindowReading } from '../interfaces/i-typed-window-reading.js';
import type { IWindowFieldProblem } from '../interfaces/i-window-field-problem.js';
import type { IWindowMoment } from '../interfaces/i-window-moment.js';
import type { IWindowProblem } from '../interfaces/i-window-problem.js';
import type { IWindowQuestion } from '../interfaces/i-window-question.js';
import { buildDayNames } from './calendar-names.function.js';
import type { LocalTimeService } from './local-time.service.js';
import { readTypedDate } from './read-typed-date.function.js';
import { readTypedLength } from './read-typed-length.function.js';
import { readTypedTime } from './read-typed-time.function.js';
import { resolveDateTimeWords } from './resolve-date-time-words.function.js';
import { toLocalDayTime } from './to-local-day-time.function.js';

const MS_PER_MINUTE = 60_000;

/**
 * Turns the typed fields of a window into a start and an end (F50, look guide §8.1).
 *
 * @remarks
 * The browser and the server read by this same code, so it uses `Intl` and no Node built-in, and takes nothing from
 * the machine. It decides which day and which time were written; what moment that is in the zone, `LocalTimeService`
 * decides. Text with two meanings gives a question, and text with none a problem in words; nothing is guessed.
 */
export class TypedWindowService {
  /**
   * @param clock - the only source of now, for `today`, `tomorrow` and a day without a year.
   * @param localTime - turns a day and a time in a zone into a moment.
   */
  constructor(
    private readonly clock: IClock,
    private readonly localTime: LocalTimeService,
  ) {}

  /**
   * Reads a window.
   *
   * @param typed - the fields as typed, with the zone and the language of the person.
   * @returns the window; or a question, when a date has two readings and all else is right; or every problem at once.
   */
  read(typed: ITypedWindow): TypedWindowReading {
    const words = resolveDateTimeWords(typed.language);
    const today = this.findToday(typed.zoneId);
    if (today === null) return toProblem(WindowField.zone, words.unknownZone(typed.zoneId));
    const start = readFields(typed.start, WindowField.date, today, typed);
    if ('lengthText' in typed.end) {
      return this.readWithLength(typed, start, typed.end.lengthText, words);
    }
    const end = readFields(typed.end, WindowField.endDate, today, typed);
    return this.readWithEnd(typed.zoneId, start, end, words);
  }

  /**
   * Reads one date and time, where no window is asked for, such as the start of an incident.
   *
   * @param typed - the two fields as typed.
   * @param context - the zone and the language of the person, and which day one without a year is.
   * @returns the moment; or a question, when the date has two readings and the time is right; or every problem at once.
   */
  readMoment(typed: ITypedMoment, context: ITypedWindowContext): TypedMomentReading {
    const { zoneId } = context;
    const words = resolveDateTimeWords(context.language);
    const today = this.findToday(zoneId);
    if (today === null) return toProblem(WindowField.zone, words.unknownZone(zoneId));
    const fields = readFields(typed, WindowField.date, today, context);
    const unread = findUnread([fields], [], words);
    if (unread !== null) return unread;
    const at = this.toMoment(fields, zoneId);
    return at === null
      ? toUnreadableDate(fields, words)
      : { outcome: TypedWindowOutcome.moment, zoneId, at };
  }

  /** @returns the day it is in a zone, or `null` when the runtime does not know the zone. */
  private findToday(zoneId: string): string | null {
    const now = this.clock.now();
    const isKnown = this.localTime.readTime(toTimeText(now.getTime()), zoneId).problem === null;
    return isKnown ? toLocalDayTime(now, zoneId).day : null;
  }

  /** Reads a window that says how long it is. The length is real time, also when the clocks change inside it. */
  private readWithLength(
    typed: ITypedWindow,
    startFields: IReadMomentFields,
    lengthText: string,
    words: IDateTimeWords,
  ): TypedWindowReading {
    const lengthProblem = { field: WindowField.length, text: words.unreadableLength(lengthText) };
    const minutes = readTypedLength(lengthText, typed.language);
    const unread = findUnread([startFields], minutes === null ? [lengthProblem] : [], words);
    if (unread !== null) return unread;
    const start = this.toMoment(startFields, typed.zoneId);
    if (start === null) return toUnreadableDate(startFields, words);
    const endMs = Date.parse(start.moment) + (minutes ?? 0) * MS_PER_MINUTE;
    const end = toWindowMoment(this.localTime.readTime(toTimeText(endMs), typed.zoneId));
    if (end === null) return { outcome: TypedWindowOutcome.problem, problems: [lengthProblem] };
    return { outcome: TypedWindowOutcome.window, zoneId: typed.zoneId, start, end };
  }

  /**
   * Reads a window with an end of its own. When the end happens twice and only its second is after the start, that one
   * is meant, because the first makes no window.
   */
  private readWithEnd(
    zoneId: string,
    startFields: IReadMomentFields,
    endFields: IReadMomentFields,
    words: IDateTimeWords,
  ): TypedWindowReading {
    const unread = findUnread([startFields, endFields], [], words);
    if (unread !== null) return unread;
    const start = this.toMoment(startFields, zoneId);
    if (start === null) return toUnreadableDate(startFields, words);
    const chosenEnd = this.toMoment(endFields, zoneId);
    if (chosenEnd === null) return toUnreadableDate(endFields, words);
    const isTooEarly = Date.parse(chosenEnd.moment) <= Date.parse(start.moment);
    const end = isTooEarly ? this.takeSecond(chosenEnd, zoneId) : chosenEnd;
    if (Date.parse(end.moment) <= Date.parse(start.moment)) {
      return toProblem(WindowField.endTime, words.endNotAfterStart);
    }
    return { outcome: TypedWindowOutcome.window, zoneId, start, end };
  }

  /** Joins a day and a time that were read to a moment, the second one when that was chosen. */
  private toMoment(fields: IReadMomentFields, zoneId: string): IWindowMoment | null {
    const text = `${fields.days[0] ?? ''}T${fields.time ?? ''}`;
    const first = toWindowMoment(this.localTime.readTime(text, zoneId));
    return first !== null && fields.typed.isSecond ? this.takeSecond(first, zoneId) : first;
  }

  /** @returns the second of a time that happens twice, and the same moment when it happens once. */
  private takeSecond(first: IWindowMoment, zoneId: string): IWindowMoment {
    if (first.secondMoment === null) return first;
    const secondText = toTimeText(Date.parse(first.secondMoment));
    const second = toWindowMoment(this.localTime.readTime(secondText, zoneId));
    return second === null
      ? first
      : { ...second, secondMoment: first.secondMoment, isSecond: true };
  }
}

/** Reads a typed date and a typed time, each on its own. */
function readFields(
  typed: ITypedMoment,
  dateField: IReadMomentFields['dateField'],
  today: string,
  { language, yearlessDay }: ITypedWindowContext,
): IReadMomentFields {
  return {
    typed,
    dateField,
    timeField: dateField === WindowField.date ? WindowField.time : WindowField.endTime,
    days: readTypedDate(typed.dateText, today, language, yearlessDay),
    time: readTypedTime(typed.timeText),
  };
}

/** Finds what stands in the way of a window: every problem at once, and the question only when there is no problem. */
function findUnread(
  moments: readonly IReadMomentFields[],
  lengthProblems: readonly IWindowFieldProblem[],
  words: IDateTimeWords,
): IWindowProblem | IWindowQuestion | null {
  const isUnreadable = moments.some(({ days, time }) => days.length === 0 || time === null);
  if (isUnreadable || lengthProblems.length > 0) {
    const problems = moments.flatMap((fields) => listProblems(fields, words));
    return { outcome: TypedWindowOutcome.problem, problems: [...problems, ...lengthProblems] };
  }
  for (const fields of moments) {
    const question = buildQuestion(fields, words);
    if (question !== null) return question;
  }
  return null;
}

/** Lists what is wrong with one date and time. Two readings count here, so that the date is not passed over. */
function listProblems(fields: IReadMomentFields, words: IDateTimeWords): IWindowFieldProblem[] {
  const problems: IWindowFieldProblem[] = [];
  if (fields.days.length === 0) {
    problems.push({ field: fields.dateField, text: words.unreadableDate(fields.typed.dateText) });
  }
  if (fields.days.length > 1) problems.push({ field: fields.dateField, text: words.twoReadings });
  if (fields.time === null) {
    problems.push({ field: fields.timeField, text: words.unreadableTime(fields.typed.timeText) });
  }
  return problems;
}

/** Asks which day was meant, or gives `null` when there is only one. */
function buildQuestion(fields: IReadMomentFields, words: IDateTimeWords): IWindowQuestion | null {
  const [first, second] = fields.days;
  if (first === undefined || second === undefined) return null;
  const toPossibleDay = (day: string): IPossibleDay => ({
    day,
    label: words.day(buildDayNames(day, words.language)),
  });
  return {
    outcome: TypedWindowOutcome.question,
    field: fields.dateField,
    text: words.whichDay(fields.typed.dateText),
    fieldText: words.twoReadings,
    days: [toPossibleDay(first), toPossibleDay(second)],
  };
}

/** The problem of a day that exists, but that no moment could be made of. */
function toUnreadableDate(fields: IReadMomentFields, words: IDateTimeWords): IWindowProblem {
  return toProblem(fields.dateField, words.unreadableDate(fields.typed.dateText));
}

/** One problem as an outcome. */
function toProblem(field: WindowField, text: string): IWindowProblem {
  return { outcome: TypedWindowOutcome.problem, problems: [{ field, text }] };
}

/** Takes the moment out of a reading, or gives `null` when it has a problem. */
function toWindowMoment(reading: ILocalTimeReading): IWindowMoment | null {
  const { moment, offsetMinutes, movedForwardMinutes, secondMoment, isPast } = reading;
  if (moment === null || offsetMinutes === null) return null;
  return { moment, offsetMinutes, movedForwardMinutes, secondMoment, isSecond: false, isPast };
}

/** Writes a moment the way `LocalTimeService` reads one: in UTC, without the milliseconds. */
function toTimeText(atMs: number): string {
  return new Date(atMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
