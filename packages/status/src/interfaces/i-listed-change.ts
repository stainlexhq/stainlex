import type { IChangeRecord } from './i-change-record.js';

/** One change in a list of them (F50, design appendix §D, screen 9). */
export interface IListedChange extends IChangeRecord {
  /** Its place in the log, which keeps changes of the same millisecond in their order. */
  place: number;
}
