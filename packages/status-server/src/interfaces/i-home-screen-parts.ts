import type {
  IStatusReader,
  IStatusStore,
  RestoreCatchUpService,
  StatusConfigPart,
} from '@stainlex/status';

import type { ApiKeyService } from '../services/api-key.service.js';
import type { DowntimeDueService } from '../services/downtime-due.service.js';
import type { LastBackupService } from '../services/last-backup.service.js';
import type { MonitorViewService } from '../services/monitor-view.service.js';
import type { RestoreMarkService } from '../services/restore-mark.service.js';
import type { SendSwitchService } from '../services/send-switch.service.js';
import type { IIncidentScreenParts } from './i-incident-screen-parts.js';

/** What Home and the change log are built from (F50, design appendix §D, screens 1 and 9). */
export interface IHomeScreenParts extends Pick<
  IIncidentScreenParts,
  'pages' | 'content' | 'forms' | 'changeForms' | 'members' | 'clock' | 'tells'
> {
  /** Reads what the tick and the change log keep. */
  reader: IStatusReader;
  /** Notes what was decided about telling people. */
  store: Pick<IStatusStore, 'reader' | 'outsideWrites'>;
  /** Reads the monitor's checks. */
  monitorViews: MonitorViewService;
  /** Says what follows from a planned time of downtime that has passed. */
  dues: DowntimeDueService;
  /** The parts that a fault in `status.yml` switches off. */
  offParts: readonly StatusConfigPart[];
  /** Whether the team is told on any channel when something stops. */
  hasTeamAlerts: boolean;
  /** Whether `backupTo` names a store. */
  hasBackups: boolean;
  /** Knows whether a test email has passed; `null` while `status.yml` lets nobody sign up for emails. */
  sendSwitch: Pick<SendSwitchService, 'isOn'> | null;
  /** Knows when the last backup was made. */
  lastBackup: Pick<LastBackupService, 'madeAtMs'>;
  /** Lists the API keys, for an owner who looks at a restored page. */
  keys: Pick<ApiKeyService, 'listKeys'>;
  /** Knows whether the page was restored, and that an owner has looked. */
  restoreMarks: RestoreMarkService;
  /** Finds what the public page no longer shows; `null` without a public store. */
  restoreCatchUp: Pick<RestoreCatchUpService, 'readFindings'> | null;
}
