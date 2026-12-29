/** A new start date of a component (F50, SP-24). */
export interface IStartDateChange {
  /** The page, whose time zone says when a day begins. */
  pageId: string;
  /** The component; a new one has no status span yet. */
  componentId: string;
  /** The first day that counts, `YYYY-MM-DD`; `null` when there is no new one. */
  startDate: string | null;
}
