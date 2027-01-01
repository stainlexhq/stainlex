import type { ILiveDocument } from '../interfaces/i-live-document.js';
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
  measureElapsed,
  readServerTime,
  shouldFetchPage,
  shouldReadLive,
  spreadDelay,
} from './page-freshness.js';
import { announceChange, markWindows, showNotice } from './page-notices.js';
import { rememberOpenLists, showPage } from './page-refresh.js';
import { watchSignUp } from './sign-up.js';

/** How often the script looks at the clocks, so how soon it notices that a laptop woke up. */
const lookEvery = 2000;

/** How long a new notice waits for a check that is under way: news that arrives in time needs no warning first. */
const holdNoticeFor = 2000;

/** A check that takes longer has failed. */
const giveUpAfter = 20_000;

/** @returns now, on both clocks. */
function readMark(): ITimeMark {
  return { steady: performance.now(), wall: Date.now() };
}

/** @returns a time in UTC as milliseconds, or 0 when there is none. */
function toTime(text: string | null | undefined): number {
  const time = Date.parse(text ?? '');
  return Number.isNaN(time) ? 0 : time;
}

/**
 * Reads `live.json` past the browser's own cache.
 *
 * @throws {Error} when it cannot be read or is something else, such as the sign-in page of a hotel's network.
 */
async function readLive(address: string, signal: AbortSignal): Promise<ILiveReading> {
  const response = await fetch(address, { cache: 'no-store', signal });
  const { serial, checkedAt, writer } = (await response.json()) as ILiveDocument;
  const time = toTime(checkedAt);
  if (!response.ok || !Number.isFinite(serial) || time === 0) {
    throw new Error('not live.json');
  }
  return {
    serial,
    checkedAt: time,
    writer,
    sentAt: toTime(response.headers.get('Date')),
    copyAge: Number(response.headers.get('Age')) * 1000,
  };
}

/**
 * Fetches this page again. The browser asks whether its copy still holds, so an unchanged page costs a few bytes.
 *
 * @throws {Error} when the answer is not a page of ours.
 */
async function fetchPage(signal: AbortSignal): Promise<Document> {
  const response = await fetch(location.pathname, { cache: 'no-cache', signal });
  const page = new DOMParser().parseFromString(await response.text(), 'text/html');
  if (!response.ok || page.documentElement.dataset.statusSerial === undefined) {
    throw new Error('not a status page');
  }
  return page;
}

/**
 * Keeps an open page up to date, and says so when it cannot (F50, design part 1 §5.2).
 *
 * @remarks
 * It runs in the reader's browser, so it reads the browser's own clocks and `Math.random`, not `IClock` and `IRandom`.
 * One timer looks at the clocks, and everything else follows from how much time has passed. So sleep, a frozen tab and
 * a corrected clock need no code of their own.
 */
class PageWatch {
  private freshness: IPageFreshness;
  private check: AbortController | null = null;
  private checkedAt = readMark();
  private isCheckDue = true;
  private chance = Math.random();
  private readonly timer: number;

  /**
   * @param liveAddress - where `live.json` is.
   * @param serial - the page's serial number.
   */
  constructor(
    private readonly liveAddress: string,
    serial: number,
  ) {
    const changedAt = toTime(document.documentElement.dataset.statusChanged);
    this.freshness = createFreshness(serial, changedAt, readMark());
    rememberOpenLists();
    const look = (): void => {
      this.look();
    };
    this.timer = setInterval(look, lookEvery);
    document.addEventListener('visibilitychange', look);
    addEventListener('pageshow', look);
    addEventListener('online', () => {
      this.isCheckDue = true;
      this.look();
    });
    this.look();
  }

  /** Starts a check when one is due, gives up one that hangs, and brings the notices up to date. */
  private look(): void {
    if (this.freshness.shownSerial === Infinity) {
      return;
    }
    const now = readMark();
    const sinceCheck = measureElapsed(this.checkedAt, now);
    if (this.check !== null && sinceCheck > giveUpAfter) {
      this.check.abort();
      this.check = null;
    }
    const delay = spreadDelay(chooseDelay(this.freshness, now, document.hidden), this.chance);
    if (this.check === null && (this.isCheckDue || sinceCheck >= delay)) {
      void this.runCheck(now);
    }
    this.showState(now);
  }

  /** Runs one check. What goes wrong is not reported: the state knows how old the page is, and says so in time. */
  private async runCheck(now: ITimeMark): Promise<void> {
    const check = new AbortController();
    this.check = check;
    this.checkedAt = now;
    this.isCheckDue = false;
    this.chance = Math.random();
    try {
      if (shouldReadLive(this.freshness, now)) {
        await this.readLive(check.signal);
      }
      if (shouldFetchPage(this.freshness)) {
        await this.takeNewerPage(await fetchPage(check.signal), check.signal);
      }
    } catch {
      // A page that cannot be fetched is a page that stays behind.
    }
    if (this.check === check) {
      this.check = null;
      this.showState(readMark());
    }
  }

  /** Reads `live.json` into the state. A failed read is part of the state too. */
  private async readLive(signal: AbortSignal): Promise<void> {
    try {
      const reading = await readLive(this.liveAddress, signal);
      this.freshness = addLiveReading(this.freshness, reading, readMark());
    } catch {
      this.freshness = addFailedRead(this.freshness);
    }
  }

  /** Shows a page if it is newer. One that is final, such as an incident's after its end, is the last one. */
  private async takeNewerPage(page: Document, signal: AbortSignal): Promise<void> {
    const { statusSerial, statusChanged } = page.documentElement.dataset;
    const serial = statusSerial === 'final' ? Infinity : Number(statusSerial);
    // A number that cannot be read is not newer either.
    const isNewer = serial > this.freshness.shownSerial;
    if (!isNewer) {
      return;
    }
    const hasNews = await showPage(page, () => !signal.aborted);
    if (hasNews === null) {
      return;
    }
    this.freshness = addShownPage(this.freshness, serial, toTime(statusChanged));
    if (serial === Infinity) {
      clearInterval(this.timer);
    }
    if (hasNews) {
      announceChange();
    }
  }

  /** Brings the notices and the planned windows up to date. */
  private showState(now: ITimeMark): void {
    const { shownSerial, checkedAt, confirmedAt, lastReadAt } = this.freshness;
    const serverTime = readServerTime(this.freshness, now);
    if (serverTime !== null) {
      markWindows(serverTime);
    }
    // Right after a sleep without a network the steady clock may be a day late, and the notice has to name the day.
    const present = this.freshness.serverTime + measureElapsed(lastReadAt, now);
    const trust = shownSerial === Infinity ? 'current' : judgeTrust(this.freshness, now);
    const isHeld = this.check !== null && measureElapsed(this.checkedAt, now) < holdNoticeFor;
    if (trust === 'current' || !isHeld) {
      const time = trust === 'by-hand' ? checkedAt : confirmedAt;
      showNotice(trust, time, serverTime === null ? now.wall : present);
    }
  }
}

watchSignUp();

const { statusLive, statusSerial } = document.documentElement.dataset;
const serial = Number(statusSerial);
if (statusLive !== undefined && Number.isFinite(serial)) {
  new PageWatch(statusLive, serial);
}
