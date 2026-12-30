import type { ISiteModel } from '../interfaces/i-site-model.js';

/**
 * Tells whether a page is a hub: it has a list of other status pages and no component of its own (F50, hub design H2).
 *
 * @param model - the public model.
 * @returns whether what the page says on top is about its list.
 */
export function isHub({
  components,
  linkedPages,
}: Pick<ISiteModel, 'components' | 'linkedPages'>): boolean {
  return components.length === 0 && linkedPages.length > 0;
}
