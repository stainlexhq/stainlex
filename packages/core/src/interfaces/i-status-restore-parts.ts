import type { IStatusModule } from '@stainlex/status';
import type { DatabaseFileService, IClosableStatusDatabase } from '@stainlex/status-runners';
import type { IStatusServerModule } from '@stainlex/status-server';
import type { IClock } from '@stainlex/writer-kit';

/** What `status restore` is built from. */
export interface IStatusRestoreParts {
  /** The rules of the page. */
  statusModule: IStatusModule;
  /** Builds what marks a restored database. */
  serverModule: IStatusServerModule;
  /**
   * Opens a database that is there.
   *
   * @param filePath - the database file.
   */
  openDatabase: (filePath: string) => Promise<IClosableStatusDatabase>;
  /** Puts one database in the place of another. */
  databaseFiles: DatabaseFileService;
  /** The only source of now. */
  clock: IClock;
}
