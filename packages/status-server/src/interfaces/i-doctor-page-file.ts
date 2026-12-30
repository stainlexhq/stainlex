import type { IMonitorHttpExchange } from '@stainlex/monitor';

/** One file of the page as the public address serves it, for `status doctor`. */
export interface IDoctorPageFile {
  /** Its key in the store. */
  key: string;
  /** Its path at the public address, such as `/live.json`. */
  path: string;
  /** What came. */
  exchange: IMonitorHttpExchange;
}
