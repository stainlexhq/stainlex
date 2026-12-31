import type { IStatusStore } from '@stainlex/status';

import type { BackupService } from '../services/backup.service.js';
import type { DoctorService } from '../services/doctor.service.js';
import type { ExportService } from '../services/export.service.js';
import type { RequestHandlerService } from '../services/request-handler.service.js';
import type { RestoreMarkService } from '../services/restore-mark.service.js';
import type { SignInLinkService } from '../services/sign-in-link.service.js';
import type { TeamAlertService } from '../services/team-alert.service.js';
import type { TickLoopService } from '../services/tick-loop.service.js';
import type { IBackupOptions } from './i-backup-options.js';
import type { IDoctorOptions } from './i-doctor-options.js';
import type { ITeamAlertOptions } from './i-team-alert-options.js';
import type { IAdminHandlerOptions } from './i-admin-handler-options.js';
import type {
  IStatuspageImportToolOptions,
  IStatuspageImportTools,
} from './i-statuspage-import-tools.js';
import type { ISubscriberHostTools } from './i-subscriber-host-tools.js';
import type { ISubscriberHandlerOptions } from './i-subscriber-handler-options.js';
import type { ITickLoopOptions } from './i-tick-loop-options.js';

/** What `createStatusServerModule` gives (F50, design part 1 §3). */
export interface IStatusServerModule {
  /**
   * Builds the handler of the admin port, with every route of the admin.
   *
   * @param options - what the host sets.
   * @returns the handler, which a server of the platform calls for each request.
   */
  createAdminHandler(options: IAdminHandlerOptions): Promise<RequestHandlerService>;

  /**
   * Builds the handler of the subscriber port, where readers sign up for emails. It has no route of the admin.
   *
   * @param options - what the host sets.
   * @returns the handler, for a listener of its own.
   */
  createSubscriberHandler(options: ISubscriberHandlerOptions): Promise<RequestHandlerService>;

  /**
   * Builds what tells the team, over the channels that `status.yml` switches on.
   *
   * @param options - the store, the configuration and what sends.
   * @returns the service every other part tells the team through; one is enough for a server.
   */
  createTeamAlertService(options: ITeamAlertOptions): TeamAlertService;

  /**
   * Builds the work the server does by itself: publishing, once a minute and after a change.
   *
   * @param options - the stores, the page's addresses and what tells the team.
   * @returns the loop, for the host to start and stop. `GET /healthz` of the handler that this module makes answers for it.
   */
  createTickLoop(options: ITickLoopOptions): TickLoopService;

  /**
   * Builds the maker of sign-in links, for the command on the host.
   *
   * @param store - the store of the open status database.
   * @returns the service. It needs no running admin.
   */
  createSignInLinkService(store: IStatusStore): SignInLinkService;

  /**
   * Builds what gives a team everything it has but the secrets, for the command on the host.
   *
   * @param store - the store of the open status database.
   * @returns the service. It needs no running admin.
   */
  createExportService(store: IStatusStore): ExportService;

  /**
   * Builds what exports, imports and deletes subscribers, for the commands on the host.
   *
   * @param store - the store of the open status database.
   * @returns the services. They need no running admin.
   */
  createSubscriberTools(store: IStatusStore): ISubscriberHostTools;

  /**
   * Builds what imports a page from Statuspage, for the command on the host. The screen has its own.
   *
   * @param options - the store of the open status database, and what calls Statuspage.
   * @returns the services. They need no running admin.
   */
  createStatuspageImportTools(options: IStatuspageImportToolOptions): IStatuspageImportTools;

  /**
   * Builds what copies the database to the private store, for the command on the host. The loop has its own.
   *
   * @param options - what copies the database, and the private store.
   * @returns the service. It needs no running admin.
   */
  createBackupService(options: IBackupOptions): BackupService;

  /**
   * Builds what marks a database as restored, for the command on the host.
   *
   * @param store - the store of the open status database.
   * @returns the service. It needs no running admin.
   */
  createRestoreMarkService(store: IStatusStore): RestoreMarkService;

  /**
   * Builds the checks of `status doctor`, for the command on the host. The handler of the admin port builds its own.
   *
   * @param options - the settings, the stores, the database and what the checks ask with.
   * @returns the doctor, for one run. It needs no running admin.
   */
  createDoctor(options: IDoctorOptions): DoctorService;
}
