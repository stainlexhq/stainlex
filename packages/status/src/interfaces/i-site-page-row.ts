/** The row of the page as the public model's query gives it (F50, appendix §A). */
export interface ISitePageRow {
  /** The page's id. */
  id: string;
  /** Its revision, which every content write moves. */
  revision: number;
  /** Its name. */
  name: string;
  /** Its IANA time zone. */
  timeZone: string;
  /** Its settings; an `IPublicPageSettings` names those that may be public. */
  settingsJson: string;
}
