import type { IStatusContentServices } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { AdminPageService } from '../services/admin-page.service.js';
import type { ApiEventMapperService } from '../services/api-event-mapper.service.js';
import type { ApiEventReaderService } from '../services/api-event-reader.service.js';
import type { ApiListService } from '../services/api-list.service.js';

/** What the calls for incidents, downtime and drafts work with (F50, appendix §D). */
export interface IApiIncidentTools {
  /** Reads and changes the page. */
  content: IStatusContentServices;
  /** Reads which part of a list a call wants. */
  lists: ApiListService;
  /** Turns incidents into answers. */
  mapper: ApiEventMapperService;
  /** Reads the one a call names. */
  reader: ApiEventReaderService;
  /** Reads the page's zone and its revision. */
  pages: AdminPageService;
  /** The only source of now. */
  clock: IClock;
}
