import type { PageTheme } from '../enums/page-theme.enum.js';
import type { ISiteLink } from './i-site-link.js';

/**
 * The settings in `page.settingsJson` that are public (F50, appendix §A). The column may hold others; they are not named
 * here, so nothing that draws the page can read them.
 */
export interface IPublicPageSettings {
  /** See `ISitePage.headline`. */
  headline?: string | null;
  /** See `ISitePage.description`. */
  description?: string | null;
  /** See `ISitePage.links`. */
  links?: readonly ISiteLink[];
  /** See `ISitePage.linkedPagesTitle`. */
  linkedPagesTitle?: string | null;
  /** See `ISitePage.theme`; dark when it is not set. */
  theme?: PageTheme;
  /** See `ISitePage.accentColour`. */
  accentColour?: string | null;
  /** See `ISitePage.logoKey`. */
  logoKey?: string | null;
  /** See `ISitePage.darkLogoKey`. */
  darkLogoKey?: string | null;
  /** See `ISitePage.isNameInLogo`. */
  isNameInLogo?: boolean;
  /** See `ISitePage.faviconKey`. */
  faviconKey?: string | null;
  /** See `ISitePage.isHiddenFromSearch`. */
  isHiddenFromSearch?: boolean;
  /** See `ISitePage.isPoweredByHidden`. */
  isPoweredByHidden?: boolean;
  /** See `ISitePage.customCss`. */
  customCss?: string | null;
  /** See `ISitePage.customHeaderHtml`. */
  customHeaderHtml?: string | null;
  /** See `ISitePage.customFooterHtml`. */
  customFooterHtml?: string | null;
}
