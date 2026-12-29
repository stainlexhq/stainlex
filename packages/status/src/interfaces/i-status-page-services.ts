import type { ApiV2SummaryService } from '../services/api-v2-summary.service.js';
import type { FrontPageService } from '../services/front-page.service.js';
import type { PageAssetService } from '../services/page-asset.service.js';

/** What draws the public page (F50, design part 3 §11). Later tasks add the other pages and the feeds. */
export interface IStatusPageServices {
  /** The style, the typefaces and the icon every page loads. */
  readonly assets: PageAssetService;
  /** The front page. */
  readonly frontPage: FrontPageService;
  /** The `/api/v2` files, for tools that read Statuspage's. */
  readonly apiV2: ApiV2SummaryService;
}
