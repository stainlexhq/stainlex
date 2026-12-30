import type { ILiveReading } from '../interfaces/i-live-reading.js';
import type { IPageFreshness } from '../interfaces/i-page-freshness.js';
import type { ITimeMark } from '../interfaces/i-time-mark.js';

const second = 1000;
const minute = 60 * second;

/** A page nobody confirmed for this long may be out of date. */
const oldAfter = 10 * minute;

/** A page that is known to be behind for this long says so, and stops asking every ten seconds. */
const behindTooLongAfter = 3 * minute;

/** This many failed reads in a row mean that we cannot know. */
const tooManyFailedReads = 3;

/** Time between two checks, before it is spread by {@link spreadDelay}. */
const delays = { soon: 10 * second, normal: minute, hidden: 5 * minute };

/** What a page can say about itself; the last two are the values of `data-status-notice`. */
export type PageTrust = 'current' | 'old' | 'by-hand';

/**
 * Measures the time since a mark. The larger of the two clocks counts: a clock that slept would make old news look new,
 * while one that was corrected forwards only causes a read too many.
 *
 * @param mark - the earlier moment.
 * @param now - the later one.
 * @returns milliseconds.
 */
export function measureElapsed(mark: ITimeMark, now: ITimeMark): number {
  return Math.max(now.steady - mark.steady, now.wall - mark.wall);
}

/**
 * Starts from what the HTML says.
 *
 * @param serial - the page's serial number.
 * @param changedAt - when the published data last changed: the page was right then, if nothing newer is known.
 * @param now - the moment the page was opened.
 * @returns the state before the first read.
 */
export function createFreshness(serial: number, changedAt: number, now: ITimeMark): IPageFreshness {
  return {
    shownSerial: serial,
    newestSerial: serial,
    checkedAt: 0,
    isWrittenByHand: false,
    serverTime: 0,
    copyAge: 0,
    confirmedAt: changedAt,
    failedReads: 0,
    lastReadAt: now,
    behindSince: null,
  };
}

/**
 * Takes in a good read of `live.json`. Two edges of a CDN can answer in the wrong order, so an older copy never takes
 * anything back.
 *
 * @param freshness - the page's state.
 * @param reading - what was read.
 * @param now - the moment of the answer.
 * @returns the new state.
 */
export function addLiveReading(
  freshness: IPageFreshness,
  reading: ILiveReading,
  now: ITimeMark,
): IPageFreshness {
  const isNewest = reading.checkedAt >= freshness.checkedAt;
  const next: IPageFreshness = {
    ...freshness,
    newestSerial: Math.max(freshness.newestSerial, reading.serial),
    checkedAt: Math.max(freshness.checkedAt, reading.checkedAt),
    isWrittenByHand: isNewest ? reading.writer === 'cli' : freshness.isWrittenByHand,
    serverTime: Math.max(readServerTime(freshness, now) ?? 0, reading.sentAt, reading.checkedAt),
    copyAge: isNewest ? reading.copyAge : 0,
    failedReads: 0,
    lastReadAt: now,
  };
  return isBehind(next)
    ? { ...next, behindSince: freshness.behindSince ?? now }
    : { ...next, behindSince: null, confirmedAt: next.checkedAt };
}

/**
 * Takes in a page that is now shown.
 *
 * @param freshness - the page's state.
 * @param serial - the serial number of the page.
 * @param changedAt - when its data last changed.
 * @returns the new state.
 */
export function addShownPage(
  freshness: IPageFreshness,
  serial: number,
  changedAt: number,
): IPageFreshness {
  const next: IPageFreshness = {
    ...freshness,
    shownSerial: serial,
    newestSerial: Math.max(freshness.newestSerial, serial),
    confirmedAt: Math.max(freshness.confirmedAt, changedAt),
  };
  if (isBehind(next)) {
    return next;
  }
  // While `live.json` cannot be read, its last time was about an older page.
  const confirmedAt = next.failedReads === 0 ? next.checkedAt : 0;
  return { ...next, behindSince: null, confirmedAt: Math.max(next.confirmedAt, confirmedAt) };
}

/**
 * Takes in a read of `live.json` that gave nothing usable.
 *
 * @param freshness - the page's state.
 * @returns the new state.
 */
export function addFailedRead(freshness: IPageFreshness): IPageFreshness {
  return { ...freshness, failedReads: freshness.failedReads + 1 };
}

/**
 * Decides what the page says about itself.
 *
 * @param freshness - the page's state.
 * @param now - the present moment.
 * @returns whether it is current, may be out of date, or was written by hand.
 */
export function judgeTrust(freshness: IPageFreshness, now: ITimeMark): PageTrust {
  const sinceRead = measureElapsed(freshness.lastReadAt, now);
  const isBlind = freshness.failedReads >= tooManyFailedReads || sinceRead > oldAfter;
  if (isBlind || isBehindTooLong(freshness, now)) {
    return 'old';
  }
  if (freshness.isWrittenByHand) {
    return 'by-hand';
  }
  // Neither is more than the real age, so the larger one is the better guess.
  const ageWhenRead = Math.max(freshness.serverTime - freshness.checkedAt, freshness.copyAge);
  return ageWhenRead + sinceRead > oldAfter ? 'old' : 'current';
}

/**
 * Tells whether to read `live.json`. While the page catches up only the page is fetched, and `live.json` once a minute.
 *
 * @param freshness - the page's state.
 * @param now - the present moment.
 * @returns true when it is to be read.
 */
export function shouldReadLive(freshness: IPageFreshness, now: ITimeMark): boolean {
  return !isBehind(freshness) || measureElapsed(freshness.lastReadAt, now) >= minute;
}

/**
 * Tells whether to fetch the page: when a newer one is known, and when `live.json` cannot say whether there is one.
 *
 * @param freshness - the page's state.
 * @returns true when the page is to be fetched.
 */
export function shouldFetchPage(freshness: IPageFreshness): boolean {
  return isBehind(freshness) || freshness.failedReads >= tooManyFailedReads;
}

/**
 * Chooses the time between two checks.
 *
 * @param freshness - the page's state.
 * @param now - the present moment.
 * @param isHidden - whether the tab is in the background.
 * @returns milliseconds, to be spread.
 */
export function chooseDelay(freshness: IPageFreshness, now: ITimeMark, isHidden: boolean): number {
  if (isHidden) {
    return isBehind(freshness) ? delays.normal : delays.hidden;
  }
  if (isBehind(freshness)) {
    return isBehindTooLong(freshness, now) ? delays.normal : delays.soon;
  }
  // A page that was never confirmed may come from the browser's own cache, days old: find out soon.
  const isUnconfirmed = freshness.checkedAt === 0;
  const isRetrying = freshness.failedReads > 0 && freshness.failedReads < tooManyFailedReads;
  return isUnconfirmed && isRetrying ? delays.soon : delays.normal;
}

/**
 * Spreads a delay by a fifth each way, so that tabs opened together do not go on asking together.
 *
 * @param delay - the delay in milliseconds.
 * @param chance - a random number from 0 up to 1.
 * @returns the spread delay.
 */
export function spreadDelay(delay: number, chance: number): number {
  return delay * (0.8 + 0.4 * chance);
}

/**
 * Works out the server's time, for what depends on the hour, since the device's clock may be wrong. Only the steady
 * clock carries it on: that one is never too fast.
 *
 * @param freshness - the page's state.
 * @param now - the present moment.
 * @returns milliseconds, or `null` before the first good read.
 */
export function readServerTime(freshness: IPageFreshness, now: ITimeMark): number | null {
  return freshness.serverTime === 0
    ? null
    : freshness.serverTime + now.steady - freshness.lastReadAt.steady;
}

/** @returns whether a newer page is known than the one the reader sees. */
function isBehind({ newestSerial, shownSerial }: IPageFreshness): boolean {
  return newestSerial > shownSerial;
}

/** @returns whether the page has been behind for three minutes. */
function isBehindTooLong({ behindSince }: IPageFreshness, now: ITimeMark): boolean {
  return behindSince !== null && measureElapsed(behindSince, now) >= behindTooLongAfter;
}
