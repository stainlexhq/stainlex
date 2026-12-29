import type { IStatusReader, StatusConfigPart } from '@stainlex/status';

import type { DowntimeDueService } from '../services/downtime-due.service.js';
import type { LastBackupService } from '../services/last-backup.service.js';
import type { IIncidentScreenParts } from './i-incident-screen-parts.js';

/** What Home and the change log are built from (F50, design appendix §D, screens 1 and 9). */
export interface IHomeScreenParts extends Pick<
  IIncidentScreenParts,
  'pages' | 'content' | 'forms' | 'changeForms' | 'members' | 'clock'
> {
  /** Reads what the tick and the change log keep. */
  reader: IStatusReader;
  /** Says what follows from a planned time of downtime that has passed. */
  dues: DowntimeDueService;
  /** The parts that a fault in `status.yml` switches off. */
  offParts: readonly StatusConfigPart[];
  /** Whether the team is told on any channel when something stops. */
  hasTeamAlerts: boolean;
  /** Whether `backupTo` names a store. */
  hasBackups: boolean;
  /** Knows when the last backup was made. */
  lastBackup: Pick<LastBackupService, 'madeAtMs'>;
}
