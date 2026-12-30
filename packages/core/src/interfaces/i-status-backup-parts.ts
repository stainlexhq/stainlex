import type { IStatusModule } from '@stainlex/status';
import type { IClosableStatusDatabase, StoreCredentialsService } from '@stainlex/status-runners';
import type { IStatusServerModule } from '@stainlex/status-server';

import type { IStatusServeParts } from './i-status-serve-parts.js';

/** What `status backup` is built from. */
export interface IStatusBackupParts extends Pick<IStatusServeParts, 'openBackupStore'> {
  /** The rules of the page. */
  statusModule: IStatusModule;
  /** Builds what makes a backup. */
  serverModule: IStatusServerModule;
  /**
   * Opens a database that is there.
   *
   * @param filePath - the database file.
   */
  openDatabase: (filePath: string) => Promise<IClosableStatusDatabase>;
  /** Finds a key of the backup store that cannot work. */
  storeCredentialsService: Pick<StoreCredentialsService, 'checkCredentials'>;
}
