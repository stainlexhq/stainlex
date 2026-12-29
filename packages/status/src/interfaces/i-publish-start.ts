import type { IPublishNote } from './i-publish-note.js';
import type { IPublishedState } from './i-published-state.js';
import type { ISiteContent } from './i-site-content.js';
import type { IStoreListing } from './i-store-listing.js';

/** All a publishing pass reads before it decides anything (F50, design part 1 §5.1). */
export interface IPublishStart {
  /** What is in the store. */
  state: IPublishedState;
  /** What the store holds, read after `state` and before `content`. */
  listing: IStoreListing;
  /** What the database knows of the last pass. */
  note: IPublishNote;
  /** The page as the database has it. */
  content: ISiteContent;
  /** The highest serial number known, from the store or from the database, passes that did not end included; 0 before the first. */
  lastSerial: number;
  /** The files that are not in the store as `publish.json` lists them. */
  changedKeys: string[];
  /** The serial numbers of the passes that need not be remembered: this writer's own, and those stopped long ago. */
  endedSerials: number[];
  /** Whether another writer publishes right now. */
  isOtherAtWork: boolean;
  /** Whether this database's own last pass got to its end. */
  isLastPassEnded: boolean;
}
