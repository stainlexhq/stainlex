import type { ISiteModelSource } from './i-site-model-source.js';

/** The page as the database has it, with its figures: a public model but for its edition (F50, design part 1 §5.3). */
export interface ISiteContent extends Omit<ISiteModelSource, 'edition'> {
  /** When the page's content was last written, in milliseconds since 1970; `null` when the log has no such change. */
  lastWrittenAtMs: number | null;
}
