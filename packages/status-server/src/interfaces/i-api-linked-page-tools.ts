import type { IStatusContentServices } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { ApiListService } from '../services/api-list.service.js';
import type { LinkedPageAdditionService } from '../services/linked-page-addition.service.js';
import type { LinkedPageLookUpService } from '../services/linked-page-look-up.service.js';

/** What the calls for the status hub work with (F50, hub design H3.4). */
export interface IApiLinkedPageTools {
  /** Reads and changes the list. */
  linkedPages: IStatusContentServices['linkedPages'];
  /** Adds what was looked up. */
  additions: LinkedPageAdditionService;
  /** Asks the pages for their name and their state, and knows our own hosts. */
  lookUps: LinkedPageLookUpService;
  /** Cuts lists into pages. */
  lists: ApiListService;
  /** The only source of now. */
  clock: IClock;
}
