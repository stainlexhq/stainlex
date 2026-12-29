import type { ApiCallContentService } from '../services/api-call-content.service.js';
import type { ApiOverviewContentService } from '../services/api-overview-content.service.js';

/** What draws the two faces of the screen "API". */
export interface IApiScreenContents {
  /** How to begin, and every call by its name. */
  overview: ApiOverviewContentService;
  /** One call. */
  calls: ApiCallContentService;
}
