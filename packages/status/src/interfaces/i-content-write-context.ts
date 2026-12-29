import type { IStatusReader } from '../ports/status-reader.port.js';

/** What a content write's plan is made from (F50, design part 1 §4.2); each attempt gets its own. */
export interface IContentWriteContext {
  /** Reads the page's content as it is for this attempt. */
  reader: IStatusReader;
  /** The time of the change, in milliseconds since 1970, for the rows the plan writes. */
  atMs: number;
}
