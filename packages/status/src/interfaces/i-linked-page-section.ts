import type { ISiteLinkedPage } from './i-site-linked-page.js';

/** A group of the list of other status pages, or the lines between two groups. */
export interface ILinkedPageSection {
  /** The group's name; `null` for lines that stand in none. */
  groupName: string | null;
  /** The name of the group before it; `null` for the first. */
  before: string | null;
  /** Its lines, in the page's order. */
  lines: ISiteLinkedPage[];
}
