import type { FrontPageService } from '../services/front-page.service.js';
import type { HistoryPageService } from '../services/history-page.service.js';
import type { IncidentPageService } from '../services/incident-page.service.js';
import type { NotFoundPageService } from '../services/not-found-page.service.js';
import type { PageAssetService } from '../services/page-asset.service.js';
import type { UptimePageService } from '../services/uptime-page.service.js';

/** What draws the public page (F50, design part 3 §11). Later tasks add the feeds. */
export interface IStatusPageServices {
  /** The style, the typefaces and the icon every page loads. */
  readonly assets: PageAssetService;
  /** The front page. */
  readonly frontPage: FrontPageService;
  /** The latest months, and each month by itself. */
  readonly historyPage: HistoryPageService;
  /** Uptime by month. */
  readonly uptimePage: UptimePageService;
  /** One incident or downtime. */
  readonly incidentPage: IncidentPageService;
  /** What an address without a file shows. */
  readonly notFoundPage: NotFoundPageService;
}
