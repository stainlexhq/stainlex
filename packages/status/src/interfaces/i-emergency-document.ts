import type { EmergencyFile } from './i-emergency-file.js';
import type { IStoreListing } from './i-store-listing.js';

/** One stored file of `emergency/` (F50, design part 1 §5.4). */
export interface IEmergencyDocument {
  /** The id in its name. */
  id: string;
  /** What it says; `null` when it does not count, for the reason in {@link fault}. */
  file: EmergencyFile | null;
  /** Why it does not count, as the end of a sentence; empty when it does. */
  fault: string;
  /** Its text as it is stored; empty for a file that is too large to be read. */
  text: string;
}

/** What tells a reader which files count. */
export interface IEmergencyFileContext {
  /** The page that is read or published. */
  pageId: string;
  /** What the store holds: a file that is too large is not read. */
  files: IStoreListing['files'];
}
