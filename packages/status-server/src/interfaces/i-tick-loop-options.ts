import type { IDocumentValidator, IHttpRequester } from '@stainlex/monitor';
import type {
  EmergencyFile,
  ICatchUpGate,
  IPublishSettings,
  IPublishTarget,
  IStatusConfig,
  IStatusStore,
  LogLine,
  RestoreCatchUpService,
} from '@stainlex/status';

import type { IBackupOptions } from './i-backup-options.js';
import type { IFeedStore } from './i-feed-store.js';
import type { ISubscriberMailOptions } from './i-subscriber-mail-options.js';
import type { IGuardedFetch } from '../ports/guarded-fetch.port.js';
import type { TeamAlertService } from '../services/team-alert.service.js';

/** What the host gives to have the work of the server done (F50, design part 1 §1). */
export interface ITickLoopOptions
  extends
    Omit<IPublishSettings, 'pageId' | 'signUp'>,
    Pick<IStatusConfig, 'adminUrl' | 'heartbeatUrl'> {
  /** The store of the open status database, which has the schema of this release. */
  store: IStatusStore;
  /** The public store: `publishTo` of `status.yml`. */
  target: IPublishTarget;
  /** The compiled `emergencyFileSchema`, for the changes made without the admin. */
  isEmergencyFile: IDocumentValidator<EmergencyFile>;
  /** Says whether the clock may change the page now. */
  catchUpGate: ICatchUpGate;
  /** The stores of the monitor's history: `monitorHistory` of `status.yml`; none when it is off. */
  feedStores: readonly IFeedStore[];
  /** Calls the listed status pages, and never an address in the server's own network. */
  guardedFetch: IGuardedFetch;
  /** What backups are made from, and the private store; `null` while `backupTo` is empty. */
  backups: IBackupOptions | null;
  /** What the emails to subscribers go out with; without it nobody can sign up, and nothing is sent. */
  subscriberMail?: ISubscriberMailOptions | null;
  /** Catches a restored database up with the public page before it is published. */
  restoreCatchUp: Pick<RestoreCatchUpService, 'drainReports' | 'prepare'>;
  /** Tells the team of a part that stops or is back. */
  alerts: TeamAlertService;
  /** Sends the heartbeat. */
  httpRequester: IHttpRequester;
  /** Told, in one line, of whatever failed. */
  reportFailure: (line: LogLine) => void;
}
