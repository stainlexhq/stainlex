import type { WaitingStepsService } from '@stainlex/status';

import type { IAdminHandlerOptions } from './i-admin-handler-options.js';

/** What the downtime screens learn of the clock from. */
export interface IDowntimeClockSource extends Pick<IAdminHandlerOptions, 'isTeamTold'> {
  /** Looks at what the clock would do. */
  waitingSteps: WaitingStepsService;
}
