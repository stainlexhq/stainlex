import type { ILinkedPageRead } from './i-linked-page-read.js';
import type { ILinkedPageShown } from './i-linked-page-shown.js';
import type { ISiteLinkedPage } from './i-site-linked-page.js';

/**
 * A line of the list of other status pages with what was read of it (F50, hub design H3.1), for the public model. Why a read
 * failed, and all else about the reads, is not among it.
 */
export interface ISiteLinkedPageRow
  extends
    Omit<ISiteLinkedPage, keyof ILinkedPageShown>,
    Pick<ILinkedPageRead, 'state' | 'stateSince' | 'readAt'> {
  /** 1 when its state is read and shown; 0 for a link without a state. */
  isRead: number;
}
