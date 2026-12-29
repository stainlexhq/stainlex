import { describe, expect, it } from 'vitest';

import type { ILiveReading } from '../interfaces/i-live-reading.js';
import type { IPageFreshness } from '../interfaces/i-page-freshness.js';
import type { ITimeMark } from '../interfaces/i-time-mark.js';
import {
  addFailedRead,
  addLiveReading,
  addShownPage,
  chooseDelay,
  createFreshness,
  judgeTrust,
  readServerTime,
  shouldReadLive,
  spreadDelay,
} from './page-freshness.js';

const second = 1000;
const minute = 60 * second;
const hour = 60 * minute;

/** The server's time when the page is opened. */
const opened = Date.parse('2026-12-29T14:44:00Z');

/** The device's clocks some time after the page was opened. Its own date is five hours wrong. */
function toMark(elapsed: number): ITimeMark {
  return { steady: elapsed, wall: opened - 5 * hour + elapsed };
}

/** A read of a `live.json` that was written `age` before the page was opened. */
function createReading(age: number, changes: Partial<ILiveReading> = {}): ILiveReading {
  return {
    serial: 7,
    checkedAt: opened - age,
    writer: 'admin',
    sentAt: opened,
    copyAge: 0,
    ...changes,
  };
}

const unread = createFreshness(7, opened - hour, toMark(0));

describe('the age of an open page (F50, task 1737)', () => {
  it('goes by the server and not by the device, whose clock is five hours wrong', () => {
    const fresh = addLiveReading(unread, createReading(30 * second), toMark(0));
    const old = addLiveReading(unread, createReading(11 * minute), toMark(0));

    expect(judgeTrust(fresh, toMark(0))).toBe('current');
    expect(judgeTrust(old, toMark(0))).toBe('old');
    expect(readServerTime(fresh, toMark(minute))).toBe(opened + minute);
  });

  it('believes the age a CDN gives, whichever way the CDN writes the date', () => {
    // It hands out a copy from an hour ago because the store is down: with the date of the copy, or with today's.
    const copy = createReading(hour, { sentAt: opened - hour, copyAge: hour });

    expect(judgeTrust(addLiveReading(unread, copy, toMark(0)), toMark(0))).toBe('old');
    expect(
      judgeTrust(addLiveReading(unread, { ...copy, sentAt: opened }, toMark(0)), toMark(0)),
    ).toBe('old');
  });

  it('counts the time a device slept, when only one of its clocks went on', () => {
    const read = addLiveReading(unread, createReading(0), toMark(0));
    const awake: ITimeMark = { steady: 2 * second, wall: toMark(9 * hour).wall };

    expect(judgeTrust(read, awake)).toBe('old');
  });

  it('is old as soon as nobody confirmed the page for ten minutes, though every read succeeds', () => {
    let state: IPageFreshness = unread;
    for (let elapsed = 0; elapsed <= 10 * minute; elapsed += minute) {
      state = addLiveReading(
        state,
        createReading(0, { sentAt: opened + elapsed }),
        toMark(elapsed),
      );
      expect(judgeTrust(state, toMark(elapsed))).toBe('current');
    }

    expect(judgeTrust(state, toMark(10 * minute + second))).toBe('old');
    expect(state.confirmedAt).toBe(opened);
  });

  it('keeps the newest news when a slower edge of the CDN answers with older ones', () => {
    const newest = addLiveReading(
      unread,
      createReading(0, { serial: 8, writer: 'cli' }),
      toMark(0),
    );
    const older = addLiveReading(newest, createReading(minute, { copyAge: hour }), toMark(minute));

    expect(older).toMatchObject({ newestSerial: 8, checkedAt: opened, isWrittenByHand: true });
    expect(older.copyAge).toBe(0);
  });

  it('names the last time at which the shown page was right, not the time of a page it has not got', () => {
    const current = addLiveReading(unread, createReading(minute), toMark(0));
    const behind = addLiveReading(
      current,
      createReading(-minute, { serial: 8, sentAt: opened + minute }),
      toMark(minute),
    );

    expect(behind.confirmedAt).toBe(opened - minute);
    expect(judgeTrust(behind, toMark(4 * minute - second))).toBe('current');
    expect(judgeTrust(behind, toMark(4 * minute))).toBe('old');
    expect(addShownPage(behind, 8, opened).confirmedAt).toBe(opened + minute);
  });

  it('does not call a page confirmed by hand old, unless it cannot read', () => {
    const byHand = addLiveReading(unread, createReading(5 * hour, { writer: 'cli' }), toMark(0));
    const blind = addFailedRead(addFailedRead(addFailedRead(byHand)));

    expect(judgeTrust(byHand, toMark(0))).toBe('by-hand');
    expect(judgeTrust(blind, toMark(0))).toBe('old');
  });
});

/** Counts the requests of one tab in each second, when the page changes at `changedAt` and the CDN is 30 seconds late. */
function countRequests(perSecond: number[], random: () => number, changedAt: number): void {
  let state = createFreshness(7, opened - hour, toMark(0));
  let at = 0;
  const count = (): void => {
    const index = Math.floor(at / second);
    perSecond[index] = (perSecond[index] ?? 0) + 1;
  };
  while (at < perSecond.length * second) {
    if (shouldReadLive(state, toMark(at))) {
      count();
      const serial = 7 + Number(at >= changedAt);
      state = addLiveReading(
        state,
        createReading(-at, { serial, sentAt: opened + at }),
        toMark(at),
      );
    }
    if (state.newestSerial > state.shownSerial) {
      count();
      state = at >= changedAt + 30 * second ? addShownPage(state, 8, opened + changedAt) : state;
    }
    at += spreadDelay(chooseDelay(state, toMark(at), false), random());
  }
}

describe('50,000 open tabs (F50, task 1737)', () => {
  it('spreads their requests when an incident starts, though all were opened in the same second', () => {
    // Mulberry32 with a fixed seed: the same tabs in every run.
    let seed = 1737;
    const random = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
    };
    const tabs = 50_000;
    const perSecond = Array.from({ length: 20 * 60 }, () => 0);

    for (let tab = 0; tab < tabs; tab++) {
      countRequests(perSecond, random, 15 * minute);
    }

    const quiet = Math.max(...perSecond.slice(10 * 60, 15 * 60));
    const incident = Math.max(...perSecond.slice(15 * 60, 17 * 60));
    // Once a minute is 833 a second. For the CDN's 30 seconds, the half that knows of the incident asks for the page every
    // ten seconds, which is 2,500 more, and each one that hears of it asks once at once: 4,167, and some for chance.
    expect(quiet).toBeLessThan(1300);
    expect(incident).toBeLessThan(5000);
  });

  it('asks five times less often in the background', () => {
    const state = addLiveReading(unread, createReading(0), toMark(0));

    expect(chooseDelay(state, toMark(0), false)).toBe(minute);
    expect(chooseDelay(state, toMark(0), true)).toBe(5 * minute);
  });

  it('stops asking every ten seconds after three minutes', () => {
    const behind = addLiveReading(unread, createReading(0, { serial: 8 }), toMark(0));

    expect(chooseDelay(behind, toMark(minute), false)).toBe(10 * second);
    expect(chooseDelay(behind, toMark(3 * minute), false)).toBe(minute);
  });
});
