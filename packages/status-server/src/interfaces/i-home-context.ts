import type { IDowntimeListEntry } from '@stainlex/status';

import type { IPublicationRow } from './i-publication-row.js';

/** What Home has read for its second column. */
export interface IHomeContext {
  /** The downtime that is running or still to come, without what waits for a person. */
  planned: readonly IDowntimeListEntry[];
  /** Whether other downtime waits for a person, so that "nothing is planned" would not be true. */
  hasDue: boolean;
  /** How publishing goes. */
  publication: IPublicationRow;
}
