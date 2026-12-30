import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';
import type { ISitePage } from '../interfaces/i-site-page.js';

/** The parts of a page that name images. */
interface IImageSource {
  page: Pick<ISitePage, 'logoKey' | 'darkLogoKey' | 'faviconKey'>;
  linkedPages: ReadonlyArray<Pick<ISiteLinkedPage, 'logoKey'>>;
}

/**
 * Lists the images of the page that the admin stores itself (F50, design appendix §F): the one list of them. A publishing
 * pass notes these keys in `publish.json`, and only that keeps the files from being deleted as left behind. So an image that
 * joins the page's look joins this list.
 *
 * @param source - the page's look and its list of other status pages.
 * @returns the keys, such as `assets/<hash>.png`; none for an image the team has not set.
 */
export function listImageKeys({ linkedPages, page }: IImageSource): string[] {
  const { logoKey, darkLogoKey, faviconKey } = page;
  const linkedLogoKeys = linkedPages.map((line) => line.logoKey);
  return [logoKey, darkLogoKey, faviconKey, ...linkedLogoKeys].filter((key) => key !== null);
}
