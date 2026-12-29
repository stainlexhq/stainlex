import type { IPublishedState } from './i-published-state.js';
import type { ISiteContent } from './i-site-content.js';

/** All a publishing pass reads before it decides anything (F50, design part 1 §5.1). */
export interface IPublishStart {
  /** What is in the store. */
  state: IPublishedState;
  /** The ids of the files in `emergency/`. */
  emergencyFileIds: string[];
  /** The page as the database has it. */
  content: ISiteContent;
  /** The highest serial number ever given, in the store or in the database; 0 before the first. */
  lastSerial: number;
  /**
   * Whether the store holds the files `publish.json` lists: the last pass got to its end, and the store is not an older or
   * another one.
   */
  isStoreAsListed: boolean;
}
