import type { IChange } from './i-change.js';
import type { IContentWrite } from './i-content-write.js';

/** Who asks for a change to the page, and what they were looking at (F50, design part 1 §4.2). */
export interface IContentRequest extends Pick<IContentWrite, 'seenRevision'> {
  /** The change's own id, its page and its maker; the service that makes the change adds the rest. */
  change: Pick<IChange, 'id' | 'pageId' | 'actor'>;
}
