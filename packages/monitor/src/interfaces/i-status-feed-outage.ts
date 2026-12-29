import type { IOutageRecord } from './i-outage-record.js';

/**
 * One outage in the status feed (F50, appendix 2 §G): the record the state keeps, with the check it belongs to.
 */
export interface IStatusFeedOutage extends IOutageRecord {
  /** The check's name. */
  check: string;
}
