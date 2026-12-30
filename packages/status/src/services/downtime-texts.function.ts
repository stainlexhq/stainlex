import type { IReadWindow } from '../interfaces/i-read-window.js';
import type { PageTimeService } from './page-time.service.js';

import { downtimeFormWords } from '../constants/downtime-form-words.constant.js';
import { draftWords } from '../constants/draft-words.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import type { INamedOverlap, IOverlapMoment } from '../interfaces/i-named-overlap.js';

const msPerDay = 86_400_000;

/** From how far away a day needs its year. */
const daysWithoutYear = 300;

/** How many names a sentence takes. */
const namesInSentence = 4;

/**
 * Names some components in a sentence.
 *
 * @param names - the components, in the page's order.
 * @returns the names, such as `Payments API, Webhooks and Dashboard`; the first three and a count when there are many.
 */
export function joinNames(names: readonly string[]): string {
  const shown = names.length > namesInSentence ? names.slice(0, namesInSentence - 1) : names;
  const others = names.length - shown.length;
  return new Intl.ListFormat('en-GB', { type: 'conjunction' }).format([
    ...shown,
    ...(others === 0 ? [] : [downtimeFormWords.moreComponents(others)]),
  ]);
}

/** @returns what readers are told when nobody writes a text (F50, design part 2 §8.1); empty without components. */
export function buildUsualMessage(names: readonly string[]): string {
  return names.length === 0
    ? ''
    : downtimeFormWords.usualMessage(joinNames(names), names.length === 1);
}

/**
 * Writes what readers are told when somebody resolves an incident and writes nothing: the usual sentence of Resolved, then
 * the components in the words of the monitor's own text of an end.
 *
 * @param names - the components the incident names, in the page's order.
 * @returns the sentence; the usual one of Resolved alone without components.
 */
export function buildUsualResolvedMessage(names: readonly string[]): string {
  return names.length === 0
    ? pageWords.usualUpdates.resolved
    : draftWords.resolvedWithoutTime(joinNames(names), names.length === 1);
}

/**
 * Writes a window for a list or a heading.
 *
 * @param time - writes days and times.
 * @param window - the start and the end, in milliseconds since 1970.
 * @param zoneId - the person's zone.
 * @param nowMs - now. The year is named only of a day that is far away.
 * @returns the window, such as `Sun 10 Jan, 22:00 to 23:00`.
 */
export function formatWindow(
  time: PageTimeService,
  [startMs, endMs]: readonly [number, number],
  zoneId: string,
  nowMs: number,
): string {
  const toDayText = (day: string): string => {
    const isFar = Math.abs(startMs - nowMs) > daysWithoutYear * msPerDay;
    return `${time.formatShortWeekday(day)}${isFar ? ` ${day.slice(0, 4)}` : ''}`;
  };
  const [startDay, endDay] = [time.toDay(startMs, zoneId), time.toDay(endMs, zoneId)];
  const [start, end] = [time.formatClock(startMs, zoneId), time.formatClock(endMs, zoneId)];
  return downtimeFormWords.window(
    `${toDayText(startDay)}, ${start}`,
    endDay === startDay ? end : `${toDayText(endDay)}, ${end}`,
  );
}

/**
 * Says that other downtime is planned on the same components at the same time (F50, design part 2 §8.1, point 4).
 *
 * @param time - writes days and times.
 * @param other - the other downtime, with the names of the components both are about.
 * @param form - the start of the person's own, their zone, and now.
 * @returns the rest of the sentence after its name. The day is named only when it is another one.
 */
export function describeOverlap(
  time: PageTimeService,
  { names, scheduledFor, scheduledUntil }: INamedOverlap,
  { startMs, zoneId, nowMs }: IOverlapMoment,
): string {
  const days = [startMs, scheduledFor, scheduledUntil].map((atMs) => time.toDay(atMs, zoneId));
  const isSameDay = new Set(days).size === 1;
  const when = isSameDay
    ? downtimeFormWords.window(
        time.formatClock(scheduledFor, zoneId),
        time.formatClock(scheduledUntil, zoneId),
      )
    : formatWindow(time, [scheduledFor, scheduledUntil], zoneId, nowMs);
  return downtimeFormWords.overlap(joinNames(names), when);
}

/** @returns the question about a start that has passed (F50, design part 2 §8.1, point 4). */
export function describePassedStart(
  time: PageTimeService,
  { start, zoneId }: IReadWindow,
  nowMs: number,
): string {
  const startMs = Date.parse(start.moment);
  const day = time.toDay(startMs, zoneId);
  const clock = time.formatClock(startMs, zoneId);
  return day === time.toDay(nowMs, zoneId)
    ? downtimeFormWords.passedToday(clock)
    : downtimeFormWords.passed(clock, time.formatWeekday(day));
}
