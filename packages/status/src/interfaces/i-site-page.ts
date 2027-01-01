import type { PageTheme } from '../enums/page-theme.enum.js';
import type { ISiteLink } from './i-site-link.js';

/** The public name and look of a page (F50, design part 3 §11, look §11). */
export interface ISitePage {
  /** Its id, as in Statuspage's API. */
  id: string;
  /** Its name. */
  name: string;
  /** Where readers open it, without a slash at the end. */
  url: string;
  /**
   * Where the form posts by which readers sign up for emails, such as `https://status-mail.example.net`. It is left out while
   * there is no sign-up, as in the models of version 1.
   */
  subscriberUrl?: string;
  /** Its IANA time zone, such as `Europe/London`. */
  timeZone: string;
  /** A line of the team's own at the top; `null` when they wrote none. */
  headline: string | null;
  /** What the page is about; `null` when they wrote nothing. */
  description: string | null;
  /** The team's own links, in their order. */
  links: ISiteLink[];
  /** The title above the list of other status pages; `null` when they gave it none, and readers see "Status pages". */
  linkedPagesTitle: string | null;
  /** Dark, light or the reader's choice. */
  theme: PageTheme;
  /** The team's own accent colour, `#rrggbb`; `null` for ours. */
  accentColour: string | null;
  /** The key of the logo's file in the store, such as `assets/<hash>.png`; `null` without a logo. */
  logoKey: string | null;
  /** The key of the logo for a dark page; `null` when the logo is good on both. */
  darkLogoKey: string | null;
  /** Whether the logo shows the name already, so that the name is not written beside it. */
  isNameInLogo: boolean;
  /** The key of the favicon's file; `null` for the first letter of the name. */
  faviconKey: string | null;
  /** Whether search engines are asked to stay away. */
  isHiddenFromSearch: boolean;
  /** Whether the line "Powered by stainlex" is left out of the footer. */
  isPoweredByHidden: boolean;
  /** The team's own stylesheet, which is loaded after ours; `null` when they wrote none. */
  customCss: string | null;
  /** The team's own header in place of ours, as HTML; `null` for ours. */
  customHeaderHtml: string | null;
  /** The team's own footer in place of ours, as HTML; `null` for ours. */
  customFooterHtml: string | null;
}
