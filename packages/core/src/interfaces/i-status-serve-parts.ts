import type { IDocumentValidator, IHttpRequester } from '@stainlex/monitor';
import type { EmergencyFile, IPublishTarget, ISiteModel, IStatusModule } from '@stainlex/status';
import type { IStatusRunnersModule, StoreCredentialsService } from '@stainlex/status-runners';
import type { IBackupOptions, IGuardedFetch, IStatusServerModule } from '@stainlex/status-server';
import type { IClock } from '@stainlex/writer-kit';

import type { CreateDoctorSources } from './i-status-doctor-parts.js';
import type { PageStoreService } from '../services/page-store.service.js';

/** What the server of the status page is built from. */
export interface IStatusServeParts {
  /** The rules and the publisher. */
  statusModule: IStatusModule;
  /** The admin and the tick: one module for one server. */
  serverModule: IStatusServerModule;
  /** Opens the database, and makes the mailer. */
  runnersModule: IStatusRunnersModule;
  /** Opens the public store, and refuses one that cannot be used. */
  pageStoreService: PageStoreService;
  /** Finds a key of the monitor's history, or of the backups, that cannot work. */
  storeCredentialsService: Pick<StoreCredentialsService, 'checkCredentials'>;
  /**
   * Opens a store of the monitor's history, with the monitor's own variables. Nothing is ever written there.
   *
   * @param address - one of `monitorHistory` of `status.yml`.
   * @param directory - the folder that a relative one is in.
   */
  openHistoryStore: (address: string, directory: string) => Pick<IPublishTarget, 'list' | 'read'>;
  /**
   * Opens the private store of the backups, with its own variables.
   *
   * @param address - `backupTo` of `status.yml`.
   * @param directory - the folder that a relative one is in.
   */
  openBackupStore: (address: string, directory: string) => IBackupOptions['files'];
  /** The compiled schema of the public model. */
  isSiteModel: IDocumentValidator<ISiteModel>;
  /** Makes what `GET P/doctor` looks at. */
  createDoctorSources: CreateDoctorSources;
  /** Calls the listed status pages, whose addresses people typed. */
  guardedFetch: IGuardedFetch;
  /** Posts to Slack and pings the heartbeat. */
  httpRequester: IHttpRequester;
  /** The compiled `emergencyFileSchema`, for the changes made without the admin. */
  isEmergencyFile: IDocumentValidator<EmergencyFile>;
  /** The only source of now. */
  clock: IClock;
  /** The version of stainlex, for `publish.json`. */
  generator: string;
}
