import type { ISitePage } from '../interfaces/i-site-page.js';

/**
 * Lists the images of the page that the admin stores itself (F50, design appendix §F): the one list of them. A publishing
 * pass notes these keys in `publish.json`, and only that keeps the files from being deleted as left behind. So an image that
 * joins the page's look joins this list.
 *
 * @param page - the page's look.
 * @returns the keys, such as `assets/<hash>.png`; none for an image the team has not set.
 */
export function listImageKeys({
  logoKey,
  darkLogoKey,
  faviconKey,
}: Pick<ISitePage, 'logoKey' | 'darkLogoKey' | 'faviconKey'>): string[] {
  return [logoKey, darkLogoKey, faviconKey].filter((key) => key !== null);
}
