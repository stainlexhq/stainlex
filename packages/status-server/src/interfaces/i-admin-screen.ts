import type { PageBrand } from '@stainlex/status';

import type { SafeHtml } from '../services/safe-html.function.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** The way back to the list a screen was opened from. */
export interface IAdminBackLink {
  /** The address of the list. */
  path: string;
  /** What the list is called. */
  label: string;
}

/** One screen of the admin, as the shell frames it (F50, look guide §4). */
export interface IAdminScreen {
  /** The heading, also in the browser's tab. */
  title: string;
  /** The heading as it is drawn, when it has more than words. */
  heading?: SafeHtml;
  /** What the tab says in place of the heading, for one that must not stay in the history of the browser, as an email address. */
  tabTitle?: string;
  /** The name, the logos and the theme of the status page. */
  brand: PageBrand;
  /** Where readers go; `null` when `status.yml` does not say. */
  publicUrl: string | null;
  /** The path of the menu's line to mark as the current one. */
  menuPath: string;
  /** Who looks at it. */
  member: ISignedInMember;
  /** What the last action did, above everything else; empty for nothing. */
  message?: SafeHtml | string;
  /** The screen this one belongs to, as a link above the heading. */
  back?: IAdminBackLink;
  /** The mark and the word beside the heading. */
  state?: SafeHtml;
  /** What stands under the heading, such as when an incident started. */
  note?: SafeHtml;
  /** The buttons beside the heading; `null` for none. */
  actions: SafeHtml | null;
  /** Everything under the heading. */
  content: SafeHtml;
}
