/** The status page as every screen of the admin needs it (F50, appendix §A, table `page`). */
export interface IAdminPage {
  /** Its id. */
  id: string;
  /** Its name, for the menu. */
  name: string;
  /** Its IANA time zone. */
  timeZone: string;
  /** Its revision when the screen was drawn. Each form sends it back, as what the person was looking at. */
  revision: number;
}
