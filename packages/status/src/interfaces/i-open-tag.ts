import type { ITextPlace } from './i-custom-text-problem.js';

/** A tag in the HTML of a team's own that was opened and not closed yet, and where it stands. */
export interface IOpenTag extends ITextPlace {
  /** Its name. */
  name: string;
}
