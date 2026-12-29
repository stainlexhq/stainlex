import type { IPublishNote } from './i-publish-note.js';
import type { IPublishedState } from './i-published-state.js';
import type { ISiteContent } from './i-site-content.js';
import type { IStoreListing } from './i-store-listing.js';
import type { IStoreStanding } from './i-store-standing.js';

/** All a publishing pass reads before it decides anything (F50, design part 1 §5.1). */
export interface IPublishStart extends IStoreStanding {
  /** What is in the store. */
  state: IPublishedState;
  /** What the store holds, read after `state` and before `content`. */
  listing: IStoreListing;
  /** What the database knows of the last pass. */
  note: IPublishNote;
  /** The page as the database has it. */
  content: ISiteContent;
  /**
   * The revision here of the change that `publish.json` names. `null` when this database does not have it: after a restore, until
   * it has published, and for an empty store.
   */
  editionRevision: number | null;
  /** Whether this database's own last pass got to its end. */
  isLastPassEnded: boolean;
}
