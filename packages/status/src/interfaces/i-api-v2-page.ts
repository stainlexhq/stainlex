/** The `page` of every `/api/v2` file, with Statuspage's keys (F50, raw 15 §9.2). */
export interface IApiV2Page {
  /** The page's id. */
  id: string;
  /** Its name. */
  name: string;
  /** Where readers open it. */
  url: string;
  /** Its IANA time zone. */
  time_zone: string;
  /** When it last changed. In the file of one incident or component, when that one did (see `ApiV2SummaryService`). */
  updated_at: string;
}
