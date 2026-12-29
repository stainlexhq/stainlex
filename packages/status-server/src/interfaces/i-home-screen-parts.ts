import type { IStatusReader, StatusConfigPart } from '@stainlex/status';

import type { IIncidentScreenParts } from './i-incident-screen-parts.js';

/** What Home and the change log are built from (F50, design appendix §D, screens 1 and 9). */
export interface IHomeScreenParts extends Pick<
  IIncidentScreenParts,
  'pages' | 'content' | 'forms' | 'changeForms' | 'members' | 'clock'
> {
  /** Reads what the tick and the change log keep. */
  reader: IStatusReader;
  /** The parts that a fault in `status.yml` switches off. */
  offParts: readonly StatusConfigPart[];
  /** Whether the team is told on any channel when something stops. */
  hasTeamAlerts: boolean;
}
