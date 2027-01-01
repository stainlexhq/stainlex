import type { ISitePage } from './i-site-page.js';

/** What a mail needs to know of the page it comes from (F50, task 1792). */
export interface IMailPage extends Pick<ISitePage, 'accentColour' | 'name' | 'timeZone' | 'url'> {
  /** The address of the subscriber port, `subscriberUrl` of `status.yml`: the links to manage and to leave are on it. */
  subscriberUrl: string;
  /** The address of the logo, as a mail program can reach it from anywhere; `null` for a page without one. The only thing a mail loads. */
  logoUrl: string | null;
}
