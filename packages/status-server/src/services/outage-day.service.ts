import { ComponentStatus, type ILocalDay } from '@stainlex/status';

import type { OutageDay } from '../interfaces/i-outage-day.js';
import type { IStagedOutage } from '../interfaces/i-staged-documents.js';

/** From one moment to another, in milliseconds since 1970. */
interface ISpan {
  startMs: number;
  endMs: number;
}

const { majorOutage, partialOutage } = ComponentStatus;

/** @returns when something was down in one of some ways. Spans that touch or overlap are one. */
function joinSpans(
  outages: readonly IStagedOutage[],
  statuses: readonly ComponentStatus[],
  untilMs: number,
): ISpan[] {
  const joined: ISpan[] = [];
  const spans = outages
    .filter(({ status }) => statuses.includes(status))
    .map(({ endedAt, startedAt }) => ({
      startMs: Date.parse(startedAt),
      endMs: endedAt === null ? untilMs : Date.parse(endedAt),
    }))
    .toSorted((a, b) => a.startMs - b.startMs);
  for (const span of spans) {
    const last = joined.at(-1);
    if (last === undefined || span.startMs > last.endMs) joined.push(span);
    else last.endMs = Math.max(last.endMs, span.endMs);
  }
  return joined;
}

/** @returns how much of a day some spans take, in seconds. A part of one counts whole, so that no outage is ever nothing. */
function sumSeconds(spans: readonly ISpan[], { endsAt, startsAt }: ILocalDay): number {
  const sumMs = spans.reduce(
    (sum, { endMs, startMs }) =>
      sum + Math.max(0, Math.min(endMs, endsAt) - Math.max(startMs, startsAt)),
    0,
  );
  return Math.ceil(sumMs / 1_000);
}

/**
 * Works out how long a component was down on each day from the list of its outages (F50, task 1908).
 *
 * @remarks
 * Two outages can overlap, when two incidents name the same component. The worse one counts then, and once, as Instatus does it
 * (raw 21 §7). **It counts seconds, and Instatus whole minutes with the minute of the end,** so a figure over few days can differ in its
 * last digits: seconds are what happened. Slowness and maintenance take nothing off on either side.
 */
export class OutageDayService {
  /**
   * @param outages - the outages of one component. One without an end goes on until the last of the days ends.
   * @param days - the days, next to each other, from `LocalTimeService`.
   * @returns the downtime of each day, in the order given.
   */
  workOutDays(outages: readonly IStagedOutage[], days: readonly ILocalDay[]): OutageDay[] {
    const untilMs = days.at(-1)?.endsAt ?? 0;
    const majorSpans = joinSpans(outages, [majorOutage], untilMs);
    const allSpans = joinSpans(outages, [majorOutage, partialOutage], untilMs);
    return days.map((day) => {
      const majorSeconds = sumSeconds(majorSpans, day);
      const partialSeconds = sumSeconds(allSpans, day) - majorSeconds;
      return { day: day.date, majorSeconds, partialSeconds };
    });
  }
}
