import type { ILiveDocument } from './i-live-document.js';

/** One good read of `live.json` with what its headers say about its age, times in milliseconds (F50, part 1 §5.2). */
export interface ILiveReading {
  /** The published serial number. */
  serial: ILiveDocument['serial'];
  /** When the writer last confirmed the page. */
  checkedAt: number;
  /** Who wrote it. */
  writer: ILiveDocument['writer'];
  /** The answer's `Date`, or 0 without one: a time on the server's clock that is never later than now. */
  sentAt: number;
  /** The answer's `Age`: how long a CDN has had this copy, 0 without one. */
  copyAge: number;
}
