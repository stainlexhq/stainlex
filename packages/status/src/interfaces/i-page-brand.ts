import type { ISitePage } from './i-site-page.js';

/** What stands for the team wherever its page or its admin names it (F50, look §11). */
export type PageBrand = Pick<
  ISitePage,
  'name' | 'theme' | 'accentColour' | 'logoKey' | 'darkLogoKey' | 'isNameInLogo' | 'faviconKey'
>;
