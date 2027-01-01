import type { IStatusClockServices, IStatusStore, LogLine } from '@stainlex/status';

import type { TeamAlertService } from '../services/team-alert.service.js';

/** What the clock's part of the tick works with (F50, design part 2 §7 and §8.2). */
export interface ITimePartParts extends Pick<IStatusStore, 'reader'> {
  /** Changes the page, and finds what the team should hear. */
  clockServices: IStatusClockServices;
  /** Tells the team. */
  alerts: TeamAlertService;
  /** `adminUrl` of `status.yml`, where the messages lead; `null` when it does not say. */
  adminUrl: string | null;
  /** Told, in one line, of steps that wait or have no effect. */
  reportFailure: (line: LogLine) => void;
}
