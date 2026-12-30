import type { ISiteModelSource } from './i-site-model-source.js';
import type { ISiteWindow } from './i-site-window.js';

/** The page as the database has it, with its figures: a public model but for its edition (F50, design part 1 §5.3). */
export interface ISiteContent extends Omit<ISiteModelSource, 'edition'> {
  /** The 90 days, with the instant the first one begins. */
  days: ISiteWindow;
  /** When the page's content was last written, in milliseconds since 1970; `null` when the log has no such change. */
  lastWrittenAtMs: number | null;
  /** The mark of the change that made the revision of the rows; `null` when the log has no such change. */
  lastChangeMark: string | null;
}
