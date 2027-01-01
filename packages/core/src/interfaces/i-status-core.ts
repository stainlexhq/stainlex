import type {
  EmergencyPublishService,
  ICommandTimes,
  IStatusModule,
  IStorePublishOutcome,
  StatusConfigService,
} from '@stainlex/status';
import type { IClosableStatusDatabase } from '@stainlex/status-runners';
import type { IDoctorReport, IMadeBackup, IStatusServerModule } from '@stainlex/status-server';

import type { StatusAdminClientService } from '../services/status-admin-client.service.js';
import type { IStatusAdminRequest } from './i-status-admin-client.js';
import type { IStatusBackupRequest } from './i-status-backup-request.js';
import type { IStatusDoctorRequest } from './i-status-doctor-request.js';
import type { IStatusEmergencyPublishOutcome } from './i-status-emergency-publish-outcome.js';
import type {
  IStatusEmergencyPublishRequest,
  IStatusEmergencyRequest,
} from './i-status-emergency-request.js';
import type { IStatusInitOutcome } from './i-status-init-outcome.js';
import type { IStatusInitRequest } from './i-status-init-request.js';
import type {
  IStatusAdminPreviewRequest,
  IStatusPreviewRequest,
} from './i-status-preview-request.js';
import type { IStatusPublishRequest } from './i-status-publish-request.js';
import type { IStatusRestoreOutcome } from './i-status-restore-outcome.js';
import type { IStatusRestoreRequest } from './i-status-restore-request.js';
import type { IStatusServeRequest } from './i-status-serve-request.js';
import type {
  IStatuspageImportOutcome,
  IStatuspageImportRequest,
} from './i-statuspage-import-request.js';

/** The status page as the front ends reach it, what `IStainlexCore.loadStatus` gives (F50, design part 1 §3). */
export interface IStatusCore {
  /** The rules, the renderer and the publisher: all that writing without the admin needs. */
  readonly statusModule: IStatusModule;

  /** Reads `status.yml`: the whole of it, or `publishTo` alone for a command that writes without the admin. */
  readonly statusConfigService: Pick<StatusConfigService, 'load' | 'readPublishTo'>;

  /** Reads the times a command is given: in the page's zone, and never with a question. */
  readonly commandTimeService: ICommandTimes;

  /**
   * Opens the API of the admin for a command (design part 3 §12). It makes no call yet. The key is `STAINLEX_STATUS_TOKEN`.
   *
   * @param request - which admin, and the command.
   * @returns the client; rejects without a key, or when the address cannot be called.
   */
  openAdminClient(request: IStatusAdminRequest): Promise<StatusAdminClientService>;

  /**
   * Writes the page that the admin drew to a folder (`status preview --admin`).
   *
   * @param request - the folder and the files.
   * @returns once they are written; rejects when the folder is not one for a preview.
   */
  writePreview(request: IStatusAdminPreviewRequest): Promise<void>;

  /**
   * Opens the public store for a command that changes the page without the admin (design part 1 §5.4). It loads neither the
   * admin nor a database, and reads no variable but the store's.
   *
   * @param request - which store, and the command.
   * @returns what reads the page and writes to it; rejects when the key of the store cannot work.
   */
  openEmergencyPublisher(request: IStatusEmergencyRequest): Promise<EmergencyPublishService>;

  /**
   * Publishes what is on record, or moves the page to a new store, without the admin and its database
   * (`status publish --without-admin`).
   *
   * @param request - which store, and from where the page moves.
   * @returns how it ended; rejects when the store cannot be used or there is no page.
   */
  publishWithoutAdmin(
    request: IStatusEmergencyPublishRequest,
  ): Promise<IStatusEmergencyPublishOutcome>;

  /**
   * Opens the status database of the host, for the commands that work on it. It never makes one.
   *
   * @param filePath - the database file.
   * @returns the open database, which the caller closes; rejects with `Status/NodeTooOld` or `Status/DatabaseUnusable`.
   */
  openDatabase(filePath: string): Promise<IClosableStatusDatabase>;

  /**
   * Loads and builds the admin, for the commands that run it or do a part of its work.
   *
   * @returns the admin's module, over {@link statusModule}.
   */
  loadServerModule(): Promise<IStatusServerModule>;

  /**
   * Runs the admin, and publishes the page after a change and once a minute (`status serve`).
   *
   * @param request - the settings, and whom to tell what.
   * @param signal - ends it; what is under way is finished first.
   * @returns once the server has stopped; rejects when the database or the public store keeps it from starting, or the port
   *   is taken.
   */
  serve(request: IStatusServeRequest, signal: AbortSignal): Promise<void>;

  /**
   * Publishes the page once from the database (`status publish`). It does not load the admin.
   *
   * @param request - which page, and where to.
   * @returns how it ended; rejects when somebody else publishes right now, or when the database or the store cannot be used.
   */
  publish(request: IStatusPublishRequest): Promise<IStorePublishOutcome>;

  /**
   * Writes the whole page to a folder and publishes nothing (`status preview`). It does not load the admin.
   *
   * @param request - which page, and the folder.
   * @returns how it ended; rejects when the folder is not one for a preview, or the database cannot be used.
   */
  preview(request: IStatusPreviewRequest): Promise<IStorePublishOutcome>;

  /**
   * Imports a page from Atlassian Statuspage (`status import statuspage`). The key is `STATUSPAGE_API_KEY`.
   *
   * @param request - which page, and into which database.
   * @param signal - stops it. What was read or written stays, and the next run goes on from there.
   * @returns how it ended; rejects when Statuspage cannot be read, another import runs, or the database cannot be used.
   */
  importStatuspage(
    request: IStatuspageImportRequest,
    signal: AbortSignal,
  ): Promise<IStatuspageImportOutcome>;

  /**
   * Copies the database to the private store of `backupTo` now (`status backup`).
   *
   * @param request - which database, and where to.
   * @returns the backup, which was checked; rejects when none could be made.
   */
  backUp(request: IStatusBackupRequest): Promise<IMadeBackup>;

  /**
   * Puts a backup in the place of the database, and marks it as restored (`status restore`).
   *
   * @param request - which backup, and which database it becomes.
   * @returns what was restored; rejects, with nothing changed, while a server runs or when the backup cannot be used.
   */
  restore(request: IStatusRestoreRequest): Promise<IStatusRestoreOutcome>;

  /**
   * Finds out what is wrong with the page, its stores, its admin and this host, and what to do (`status doctor`). It works
   * without a running server too.
   *
   * @param request - the settings, and where the database is.
   * @returns what every check found. What cannot be opened is a finding, never a rejection.
   */
  doctor(request: IStatusDoctorRequest): Promise<IDoctorReport>;

  /**
   * Writes the files of a new status page into the start directory (`status init`), after it has tried the store and the
   * address.
   *
   * @param request - the options, and the way to ask for the store's key.
   * @returns what was written and what to do next; rejects when an option cannot be used or a file is in the way.
   */
  init(request: IStatusInitRequest): Promise<IStatusInitOutcome>;
}
