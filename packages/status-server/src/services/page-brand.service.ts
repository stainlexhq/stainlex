import { type IStatusReader, type PageBrand, PageTheme, readPageFields } from '@stainlex/status';

import { AnswerTimedOutException } from '../exceptions/answer-timed-out.exception.js';
import type { IPageSettingsRow } from '../interfaces/i-page-settings-row.js';
import { withinTime } from './within-time.function.js';

/** How long a page waits for the name on it. */
const readTimeoutMs = 2_000;

/** What stands on a page before the status page has a name, and while the database cannot be read. */
const namelessBrand: PageBrand = {
  name: 'Status page',
  theme: PageTheme.dark,
  accentColour: null,
  logoKey: null,
  darkLogoKey: null,
  isNameInLogo: false,
  faviconKey: null,
};

/** Knows whose admin this is: the team's own name and logo stand on every page of it (F50, look guide §11). */
export class PageBrandService {
  /** @param reader - reads the page. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * Reads the name, the logos, the theme and the colour.
   *
   * @returns them. It never rejects: the page that says that something went wrong needs them too, and may come because the
   *   database cannot be read.
   */
  async readBrand(): Promise<PageBrand> {
    try {
      const reading = this.reader.readAll<IPageSettingsRow>({
        sql: 'SELECT name, timeZone, settingsJson FROM page ORDER BY id LIMIT 1',
        values: [],
      });
      const [row] = await withinTime(reading, readTimeoutMs, () => new AnswerTimedOutException());
      return row === undefined ? namelessBrand : readPageFields(row);
    } catch {
      return namelessBrand;
    }
  }
}
