/** The time zone of a page as a query gives it (F50, appendix §A, table `page`). */
export interface IPageTimeZoneRow {
  /** The IANA zone. */
  readonly timeZone: string;
}
