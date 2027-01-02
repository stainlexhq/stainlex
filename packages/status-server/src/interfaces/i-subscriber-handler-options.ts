import type {
  IBackupStore,
  IPublishTarget,
  IStatusEmailConfig,
  IStatusStore,
} from '@stainlex/status';

import type { IAdminMailOptions } from './i-admin-mail-options.js';
import type { IRequestHandlerOptions } from './i-request-handler-options.js';
import type { TeamAlertService } from '../services/team-alert.service.js';

/** What the subscriber port needs to know of the host it runs on (F50, design part 2 §10.1). */
export interface ISubscriberHandlerOptions
  extends IRequestHandlerOptions, Pick<IAdminMailOptions, 'runAfterAnswer'> {
  /** The store of the open status database, which has the schema of this release. */
  store: IStatusStore;
  /** The store the page is published to, which also holds the team's logos and icon. */
  publishTarget: IPublishTarget;
  /** The private store of the backups, which gets a note of everybody who leaves; `null` while `backupTo` is empty. */
  backupFiles: IBackupStore | null;
  /** `publicUrl` of `status.yml`: the only page whose form signs anybody up. */
  publicUrl: string;
  /** `subscriberUrl` of `status.yml`: where this port is reached. */
  subscriberUrl: string;
  /**
   * The sender of `status.yml`; `null` when no mail can be sent. Without one whose test email has passed nobody can sign up, but
   * whoever has a link can still confirm, change and leave.
   */
  email: Pick<IStatusEmailConfig, 'from' | 'smtpUrl' | 'perDay'> | null;
  /** Tells the team when sign-up is paused. */
  alerts: Pick<TeamAlertService, 'tell'>;
}
