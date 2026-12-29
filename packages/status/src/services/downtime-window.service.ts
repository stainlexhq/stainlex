import { describeRepeatedTime, describeSkippedTime } from './describe-clock-change.function.js';
import type { IReadWindow } from '../interfaces/i-read-window.js';
import type { ITypedWindow } from '../interfaces/i-typed-window.js';
import type { IWindowMoment } from '../interfaces/i-window-moment.js';
import type { LocalTimeService } from './local-time.service.js';
import type { PageTimeService } from './page-time.service.js';
import { pageWords } from '../constants/page-words.constant.js';
import { TypedWindowOutcome } from '../enums/typed-window-outcome.enum.js';
import type { TypedWindowService } from './typed-window.service.js';
import { WindowField } from '../enums/window-field.enum.js';
import type { WindowReadBackService } from './window-read-back.service.js';

import { downtimeLengths, usualLength } from '../constants/downtime-lengths.constant.js';
import type { IDowntimeWindowReading } from '../interfaces/i-downtime-window-reading.js';
import type { ITypedDowntimeWindow } from '../interfaces/i-typed-downtime-window.js';

/** The language of the admin's words. */
const { language } = pageWords;

const msPerMinute = 60_000;

/** The longest count of minutes a typed length can have. */
const maximumLengthCount = 9999;

/** The name of the form's field for each field the reader knows. */
const fieldNames: Record<WindowField, string> = {
  [WindowField.date]: 'startDate',
  [WindowField.time]: 'startTime',
  [WindowField.length]: 'length',
  [WindowField.endDate]: 'startDate',
  [WindowField.endTime]: 'startTime',
  [WindowField.zone]: 'startDate',
};

const unread: IDowntimeWindowReading = {
  ...{ window: null, readBack: '', errors: new Map(), question: null },
  ...{ skipped: null, repeated: null },
};

/**
 * Turns the fields of a downtime's window into moments and back (F50, look guide §8.1).
 *
 * @remarks
 * The server and the script of the admin run this same code, so what a person sees while typing is what is saved.
 */
export class DowntimeWindowService {
  /**
   * @param reader - reads typed dates, times and lengths.
   * @param readBacks - writes back what was understood.
   * @param localTime - knows the offsets of a zone.
   * @param pageTime - writes days and times.
   */
  constructor(
    private readonly reader: TypedWindowService,
    private readonly readBacks: WindowReadBackService,
    private readonly localTime: LocalTimeService,
    private readonly pageTime: PageTimeService,
  ) {}

  /**
   * Reads the fields.
   *
   * @param typed - the fields.
   * @param zoneId - the zone they were typed in.
   * @param pageZoneId - the zone of the page.
   * @returns the window with what was understood; or what is wrong; or the question that comes first.
   */
  readWindow(
    typed: ITypedDowntimeWindow,
    zoneId: string,
    pageZoneId: string,
  ): IDowntimeWindowReading {
    const reading = this.reader.read(toTypedWindow(typed, zoneId, typed.which === 'second'));
    if (reading.outcome === TypedWindowOutcome.problem) {
      const errors = reading.problems.map(({ field, text }) => [fieldNames[field], text] as const);
      return { ...unread, errors: new Map(errors) };
    }
    if (reading.outcome === TypedWindowOutcome.question) {
      return { ...unread, question: reading };
    }
    const first = this.reader.read(toTypedWindow(typed, zoneId, false));
    return {
      ...unread,
      window: reading,
      readBack: this.readBacks.buildReadBack(reading, pageZoneId, language),
      skipped: describeSkippedTime(reading.start, zoneId, language),
      repeated:
        first.outcome === TypedWindowOutcome.window
          ? describeRepeatedTime(first.start, zoneId, language)
          : null,
    };
  }

  /**
   * Says when a new downtime is unless a person changes it: from the next full hour, for an hour.
   *
   * @param nowMs - now.
   * @param zoneId - the person's zone, whose hours count.
   * @returns the fields.
   */
  suggestWindow(nowMs: number, zoneId: string): ITypedDowntimeWindow {
    const minutesPast = Number(this.pageTime.formatClock(nowMs, zoneId).slice(3));
    const minuteMs = Math.floor(nowMs / msPerMinute) * msPerMinute;
    const startMs = minuteMs + (60 - minutesPast) * msPerMinute;
    return { ...this.toTypedStart(startMs, zoneId), length: usualLength };
  }

  /**
   * Writes a window into the fields.
   *
   * @param startMs - the start.
   * @param endMs - the end.
   * @param zoneId - the person's zone.
   * @returns the fields.
   */
  toTypedWindow(startMs: number, endMs: number, zoneId: string): ITypedDowntimeWindow {
    return { ...this.toTypedStart(startMs, zoneId), length: toLengthText(endMs - startMs) };
  }

  /**
   * Describes a window that is saved the way a typed one is, for the same words about it.
   *
   * @param startMs - the start.
   * @param endMs - the end.
   * @param zoneId - the person's zone.
   * @returns the window.
   */
  toReadWindow(startMs: number, endMs: number, zoneId: string): IReadWindow {
    return {
      ...{ outcome: TypedWindowOutcome.window, zoneId },
      ...{ start: this.toMoment(startMs, zoneId), end: this.toMoment(endMs, zoneId) },
    };
  }

  /**
   * Says when a saved window is for everybody else, after the person's own time was said.
   *
   * @param startMs - the start.
   * @param endMs - the end.
   * @param zoneId - the person's zone.
   * @param pageZoneId - the zone of the page.
   * @returns the start in UTC and in the page's zone. The whole read-back, with both offsets, when the clocks change inside
   *   the window: without them its end can stand before its start.
   */
  describeElsewhere(startMs: number, endMs: number, zoneId: string, pageZoneId: string): string {
    const window = this.toReadWindow(startMs, endMs, zoneId);
    return window.start.offsetMinutes === window.end.offsetMinutes
      ? this.readBacks.buildOtherZonesText(window.start, zoneId, pageZoneId, language)
      : this.readBacks.buildReadBack(window, pageZoneId, language);
  }

  /** @returns the fields of a start, which of two it is included. */
  private toTypedStart(startMs: number, zoneId: string): Omit<ITypedDowntimeWindow, 'length'> {
    const day = this.pageTime.toDay(startMs, zoneId);
    const typed = {
      startDate: `${this.pageTime.formatShortDay(day)} ${day.slice(0, 4)}`,
      startTime: this.pageTime.formatClock(startMs, zoneId),
    };
    const { moment } = this.localTime.readTime(`${day}T${typed.startTime}`, zoneId);
    const isSecond = moment !== null && startMs - Date.parse(moment) >= msPerMinute;
    return { ...typed, which: isSecond ? 'second' : 'first' };
  }

  private toMoment(atMs: number, zoneId: string): IWindowMoment {
    const text = new Date(atMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const { moment, offsetMinutes, isPast } = this.localTime.readTime(text, zoneId);
    return {
      ...{ moment: moment ?? text, offsetMinutes: offsetMinutes ?? 0, isPast },
      ...{ movedForwardMinutes: 0, secondMoment: null, isSecond: false },
    };
  }
}

/** @returns the fields as the reader takes them. */
function toTypedWindow(
  { startDate, startTime, length }: ITypedDowntimeWindow,
  zoneId: string,
  isSecond: boolean,
): ITypedWindow {
  return {
    start: { dateText: startDate, timeText: startTime, isSecond },
    end: { lengthText: length },
    ...{ zoneId, language },
  };
}

/** @returns a length as the reader takes it: one of the list, or a count of minutes, or of hours when that is too long. */
function toLengthText(lengthMs: number): string {
  const minutes = Math.round(lengthMs / msPerMinute);
  const [listed] = [...downtimeLengths].find(([, count]) => count === minutes) ?? [];
  const counted =
    minutes > maximumLengthCount ? `${Math.round(minutes / 60)} hours` : `${minutes} minutes`;
  return listed ?? counted;
}
