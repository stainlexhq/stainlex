import type { PageBrand } from '@stainlex/status';

/** The status page as every screen of the admin needs it (F50, appendix §A, table `page`). */
export interface IAdminPage {
  /** Its id. */
  id: string;
  /** Its name, logos and theme, for the menu. */
  brand: PageBrand;
  /** Its IANA time zone. */
  timeZone: string;
  /** Its revision when the screen was drawn. Each form sends it back, as what the person was looking at. */
  revision: number;
  /** Whether the public page holds changes that are not in this database, so that nothing is published. */
  isBehind: boolean;
}
