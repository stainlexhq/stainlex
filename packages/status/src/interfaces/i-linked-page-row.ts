import type { ILinkedPage } from './i-linked-page.js';

/** A line of the list as a query gives it: the switch is 0 or 1 (F50, hub design H3.1). */
export interface ILinkedPageRow extends Omit<ILinkedPage, 'isRead'> {
  isRead: number;
}
