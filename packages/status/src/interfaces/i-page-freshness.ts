import type { ITimeMark } from './i-time-mark.js';

/**
 * What an open page knows about its own age (F50, design part 1 §5.2). Times are milliseconds on the server's clock, 0
 * when unknown, and marks are on the device's.
 */
export interface IPageFreshness {
  /** The serial number of the page the reader sees. */
  shownSerial: number;
  /** The highest serial number heard of. */
  newestSerial: number;
  /** The newest time at which a writer confirmed the page. */
  checkedAt: number;
  /** Whether that writer was the CLI. */
  isWrittenByHand: boolean;
  /** The server's time at `lastReadAt`: never later than the real one, so that it makes nothing look older. */
  serverTime: number;
  /** How long a CDN had held the newest copy of `live.json` at `lastReadAt`. */
  copyAge: number;
  /** The newest time at which what the reader sees was known to be right. */
  confirmedAt: number;
  /** Failed reads of `live.json` in a row. */
  failedReads: number;
  /** The last good read of `live.json`, and before the first one the moment the page was opened. */
  lastReadAt: ITimeMark;
  /** Since when a newer page is known that the reader does not see, or `null`. */
  behindSince: ITimeMark | null;
}
