import type { IStatusStore, LinkedPageService } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { TeamAlertService } from '../services/team-alert.service.js';
import type { ITickLoopOptions } from './i-tick-loop-options.js';

/** What finds the listed status pages that give no state, and tells the team of them (F50, hub design H3.4). */
export interface ILinkedPageTroubleParts extends Pick<ITickLoopOptions, 'reportFailure'> {
  /** Remembers what the team was told. */
  store: IStatusStore;
  /** Lists the pages and what was read of them. */
  linkedPages: Pick<LinkedPageService, 'list' | 'listReads'>;
  /** Tells the team. */
  alerts: Pick<TeamAlertService, 'tell' | 'hasChannels'>;
  /** Where the message leads; `null` when it is not known. */
  adminUrl: string | null;
  /** The only source of now. */
  clock: IClock;
}
