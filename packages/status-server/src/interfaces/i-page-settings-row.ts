/** The status page with its settings, as the database gives it (F50, appendix §A, table `page`). */
export interface IPageSettingsRow {
  /** `page.name`. */
  name: string;
  /** `page.timeZone`. */
  timeZone: string;
  /** `page.settingsJson`. */
  settingsJson: string;
}
