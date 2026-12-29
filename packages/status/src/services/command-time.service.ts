import type { IClock } from '@stainlex/writer-kit';

import { pageWords } from '../constants/page-words.constant.js';
import { TypedWindowOutcome } from '../enums/typed-window-outcome.enum.js';
import { YearlessDay } from '../enums/yearless-day.enum.js';
import { TypedTimeRefusedException } from '../exceptions/typed-time-refused.exception.js';
import type {
  ICommandMoment,
  ICommandWindow,
  ICommandZones,
  ITypedCommandWindow,
  ITypedWindowMove,
} from '../interfaces/i-command-time.js';
import type { IDowntimeWindow } from '../interfaces/i-downtime-window.js';
import type { IDowntimeWindowReading } from '../interfaces/i-downtime-window-reading.js';
import type { IReadWindow } from '../interfaces/i-read-window.js';
import type { ITypedDowntimeWindow } from '../interfaces/i-typed-downtime-window.js';
import type { IWindowQuestion } from '../interfaces/i-window-question.js';
import type { DowntimeWindowService } from './downtime-window.service.js';
import type { LocalTimeService } from './local-time.service.js';
import type { TypedWindowService } from './typed-window.service.js';
import type { WindowReadBackService } from './window-read-back.service.js';

const { language } = pageWords;

const msPerMinute = 60_000;

/** A length for when only the start is asked for. */
const anyLength = '1 hour';

/** `2027-01-10T22:00`, with or without seconds and an offset. */
const isoPattern = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?$/i;

/** The offset of such a time. */
const offsetPattern = /(?:Z|[+-]\d{2}:\d{2})$/i;

/** A time with its date, if any, before it. Four digits alone are a year, and no time. */
const dateTimePattern =
  /^(?:(?<date>.*[^\s,])[\s,]+)?(?<time>\d{1,2}[:.]\d{2}(?: ?[ap]m)?|\d{1,2} ?[ap]m)$/i;

/** The start of a window as the reader takes it. */
type TypedStart = Omit<ITypedDowntimeWindow, 'length'>;

/** What the times of a command are read and written with. */
interface ICommandTimeParts {
  clock: IClock;
  localTime: LocalTimeService;
  reader: TypedWindowService;
  windows: DowntimeWindowService;
  readBacks: WindowReadBackService;
}

/**
 * Reads the times of a command line (F50, design part 2 §8.1): as the admin's forms do, but a question becomes an error,
 * because a command never asks.
 *
 * @remarks
 * A time without an offset is in the page's zone. An offset, such as `+01:00`, decides which of two is meant when the clocks
 * go back.
 */
export class CommandTimeService {
  /** @param parts - the clock, and the readers the forms use. */
  constructor(private readonly parts: ICommandTimeParts) {}

  /**
   * Reads the window of a new downtime.
   *
   * @param typed - the start and the length.
   * @param zones - the page's zone, and this computer's.
   * @returns the window, and what to print before it is used.
   * @throws {TypedTimeRefusedException} when one cannot be read, or has two readings.
   */
  readWindow({ startText, lengthText }: ITypedCommandWindow, zones: ICommandZones): ICommandWindow {
    const start = this.readStart(startText, zones.pageZoneId);
    const reading = this.readTyped({ ...start, length: lengthText }, zones.pageZoneId);
    const startMs = Date.parse(reading.window.start.moment);
    const isMinuteOver = startMs + msPerMinute <= this.parts.clock.now().getTime();
    if (isTimeAlone(startText) && isMinuteOver) {
      throw new TypedTimeRefusedException(
        `${startText} today has passed. Write the date too, or "now".`,
      );
    }
    const endMs = Date.parse(reading.window.end.moment);
    const notes = describeClockChange(reading, startText);
    return { startMs, endMs, readBack: [this.describeWindow([startMs, endMs], zones), ...notes] };
  }

  /**
   * Reads how a downtime's window changes. A new start keeps the length, unless there is a new one.
   *
   * @param move - what changes.
   * @param present - the window as it is.
   * @param zones - the page's zone, and this computer's.
   * @returns the new window, and what to print before it is used.
   * @throws {TypedTimeRefusedException} as {@link readWindow} does.
   */
  moveWindow(
    { startText, lengthText, extraText }: ITypedWindowMove,
    { scheduledFor, scheduledUntil }: IDowntimeWindow,
    zones: ICommandZones,
  ): ICommandWindow {
    if (startText !== undefined) {
      const moved = this.readWindow({ startText, lengthText: lengthText ?? anyLength }, zones);
      const endMs =
        lengthText === undefined ? moved.startMs + scheduledUntil - scheduledFor : moved.endMs;
      const [, ...notes] = moved.readBack;
      const readBack = [this.describeWindow([moved.startMs, endMs], zones), ...notes];
      return { startMs: moved.startMs, endMs, readBack };
    }
    const typedText = lengthText ?? extraText ?? '';
    const typed = this.toFields(scheduledFor, zones.pageZoneId);
    const { window } = this.readTyped({ ...typed, length: typedText }, zones.pageZoneId);
    const lengthMs = Date.parse(window.end.moment) - Date.parse(window.start.moment);
    const endMs = (lengthText === undefined ? scheduledUntil : scheduledFor) + lengthMs;
    const readBack = [this.describeWindow([scheduledFor, endMs], zones)];
    return { startMs: scheduledFor, endMs, readBack };
  }

  /**
   * Reads when something began. A day without a year is the latest such day.
   *
   * @param text - the date and the time, or a time of today.
   * @param zones - the page's zone, and this computer's.
   * @returns the moment, and what to print before it is used.
   * @throws {TypedTimeRefusedException} as {@link readWindow} does, and for a time that is still to come.
   */
  readPastMoment(text: string, zones: ICommandZones): ICommandMoment {
    const { pageZoneId } = zones;
    const { startDate, startTime, which } = this.readStart(text, pageZoneId);
    const typed = { dateText: startDate, timeText: startTime, isSecond: which === 'second' };
    const reading = this.parts.reader.readMoment(typed, {
      ...{ zoneId: pageZoneId, language, yearlessDay: YearlessDay.latest },
    });
    if (reading.outcome === TypedWindowOutcome.problem) {
      throw new TypedTimeRefusedException(
        reading.problems.map((problem) => problem.text).join(' '),
      );
    }
    if (reading.outcome === TypedWindowOutcome.question) throw refuseTwoDays(reading);
    const startMs = Date.parse(reading.at.moment);
    if (startMs > this.parts.clock.now().getTime()) {
      throw new TypedTimeRefusedException(
        `${text} is still to come on the page's clock, ${pageZoneId}. Write a time that has passed.`,
      );
    }
    const at = this.parts.windows.toReadWindow(startMs, startMs, zones.ownZoneId).start;
    const own = { outcome: TypedWindowOutcome.moment, zoneId: zones.ownZoneId, at } as const;
    const readBack = this.parts.readBacks.buildMomentReadBack(own, pageZoneId, language);
    return { startMs, readBack: [toOwnTime(zones, readBack)] };
  }

  /** Splits a start into its fields; throws when there is no time in it. */
  private readStart(text: string, zoneId: string): TypedStart {
    const plain = text.trim();
    if (plain.toLowerCase() === 'now') {
      return this.toFields(this.parts.clock.now().getTime(), zoneId);
    }
    if (isoPattern.test(plain)) return this.readIsoStart(plain, zoneId);
    const { date = 'today', time } = dateTimePattern.exec(plain)?.groups ?? {};
    if (time === undefined) {
      throw new TypedTimeRefusedException(
        `"${text}" is not a date and a time. Write it like 2027-01-10T22:00, "10 Jan 22:00", 22:00 for today, or now.`,
      );
    }
    return { startDate: date, startTime: time, which: 'first' };
  }

  /** Splits a start such as `2027-01-10T22:00`. An offset gives the moment, which is then written in the page's zone. */
  private readIsoStart(text: string, zoneId: string): TypedStart {
    const { moment } = this.parts.localTime.readTime(text.replace(' ', 'T').toUpperCase(), zoneId);
    if (moment !== null && hasOffset(text)) return this.toFields(Date.parse(moment), zoneId);
    return { startDate: text.slice(0, 10), startTime: text.slice(11, 16), which: 'first' };
  }

  /** Reads the fields; throws for a problem and for a question. */
  private readTyped(
    typed: ITypedDowntimeWindow,
    zoneId: string,
  ): IDowntimeWindowReading & { window: IReadWindow } {
    const reading = this.parts.windows.readWindow(typed, zoneId, zoneId);
    if (reading.question !== null) throw refuseTwoDays(reading.question);
    if (reading.window === null) {
      throw new TypedTimeRefusedException([...reading.errors.values()].join(' '));
    }
    return { ...reading, window: reading.window };
  }

  /** @returns a moment as the fields of a form, to the minute. */
  private toFields(atMs: number, zoneId: string): TypedStart {
    const { length: _length, ...start } = this.parts.windows.toTypedWindow(atMs, atMs, zoneId);
    return start;
  }

  /** @returns a window on this computer's clock, in UTC and on the page's clock. */
  private describeWindow(
    [startMs, endMs]: readonly [number, number],
    zones: ICommandZones,
  ): string {
    const window = this.parts.windows.toReadWindow(startMs, endMs, zones.ownZoneId);
    const readBack = this.parts.readBacks.buildReadBack(window, zones.pageZoneId, language);
    return toOwnTime(zones, readBack);
  }
}

/** @returns a read-back that says whose time it begins with. */
function toOwnTime({ ownZoneId }: ICommandZones, readBack: string): string {
  return `On your clock (${ownZoneId}): ${readBack}`;
}

/** @returns whether a time says how far it is from UTC. */
function hasOffset(text: string): boolean {
  return isoPattern.test(text) && offsetPattern.test(text);
}

/** @returns whether a start is a time without its date. */
function isTimeAlone(text: string): boolean {
  const groups = dateTimePattern.exec(text.trim())?.groups;
  return groups !== undefined && groups.date === undefined;
}

/** @returns the refusal of a date with two readings, with both days as they can be written. */
function refuseTwoDays({
  days: [first, second],
  text,
}: IWindowQuestion): TypedTimeRefusedException {
  return new TypedTimeRefusedException(
    `${text} Write ${first.day} for ${first.label}, or ${second.day} for ${second.label}.`,
  );
}

/** @returns what a clock change did to the start that was typed. */
function describeClockChange(
  { repeated, skipped, window }: IDowntimeWindowReading,
  startText: string,
): string[] {
  if (skipped !== null) return [`${skipped.title} ${skipped.text}`];
  const secondMoment = window?.start.secondMoment ?? null;
  if (repeated === null || secondMoment === null || hasOffset(startText.trim())) return [];
  const secondText = secondMoment.replace(/\.\d{3}Z$/, 'Z');
  return [
    `The clocks go back that night, so this time comes twice. This is the first one; the second is ${secondText}.`,
  ];
}
