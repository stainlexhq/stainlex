import type { ISiteModel } from './i-site-model.js';
import type { ISitePage } from './i-site-page.js';

/** What version 3 brought to the page. */
type LaterField = 'isPoweredByHidden' | 'linkedPagesTitle';

/** A `site.json` as any version of stainlex may have written it (F50, hub design H3.2): what came later may be missing. */
export interface IStoredSiteModel extends Omit<ISiteModel, 'linkedPages' | 'page'> {
  /** Version 3 brought it. */
  linkedPages?: ISiteModel['linkedPages'];
  /** The page's name and look. */
  page: Omit<ISitePage, LaterField> & Partial<Pick<ISitePage, LaterField>>;
}
