import type { ComponentSignalService, IStatusReader } from '@stainlex/status';

import type { FeedReaderService } from '../services/feed-reader.service.js';
import type { FeedSourceService } from '../services/feed-source.service.js';
import type { FeedTroubleService } from '../services/feed-trouble.service.js';
import type { TeamAlertService } from '../services/team-alert.service.js';

/** What reading the monitor works with (F50, design part 2 §6.2). */
export interface IFeedPartServices {
  /** Reads the database. */
  reader: IStatusReader;
  /** Fetches the feeds. */
  feeds: FeedReaderService;
  /** Keeps the last good ones. */
  sources: FeedSourceService;
  /** Judges them. */
  signals: ComponentSignalService;
  /** Finds what the team must know. */
  troubles: FeedTroubleService;
  /** Tells it. */
  alerts: TeamAlertService;
}
