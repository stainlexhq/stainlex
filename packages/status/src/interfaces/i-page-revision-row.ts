/** The one column of `page` that a content write reads by itself (F50, appendix §A). */
export interface IPageRevisionRow {
  /** How many content writes the page has had, counted from 1. */
  readonly revision: number;
}
