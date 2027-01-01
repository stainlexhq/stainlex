import type { ISiteLinkedPage } from './i-site-linked-page.js';

/** The lines of a list by what is known of them (F50, hub design H6). A link without a state is in none but `lineCount`. */
export interface ILinkedPageSummary {
  /** How many lines there are, links without a state among them. */
  lineCount: number;
  /** How many of them are read at all. */
  readCount: number;
  /** Those with trouble, the worst first; between equals, the first on the page. */
  failing: ISiteLinkedPage[];
  /** Those under maintenance, in the page's order. */
  inWork: ISiteLinkedPage[];
  /** Those of which nothing is known, in the page's order. */
  silent: ISiteLinkedPage[];
  /** How many say that all is well. */
  wellCount: number;
}
