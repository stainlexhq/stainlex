import type { IHttpRequester } from '@stainlex/monitor';
import type { IStatusModule } from '@stainlex/status';
import type { IClosableStatusDatabase } from '@stainlex/status-runners';
import type { IClock } from '@stainlex/writer-kit';

import type { PageStoreService } from '../services/page-store.service.js';

/** What the commands that publish the page are built from. */
export interface IStatusPublishParts {
  /** The rules and the publisher. */
  statusModule: IStatusModule;
  /**
   * Opens a database that is there.
   *
   * @param filePath - the database file.
   */
  openDatabase: (filePath: string) => Promise<IClosableStatusDatabase>;
  /** Opens the public store, and refuses one that cannot be used. */
  pageStoreService: PageStoreService;
  /** Reads the page from where readers open it. */
  httpRequester: IHttpRequester;
  /** The only source of now. */
  clock: IClock;
  /** The version of stainlex, for `publish.json`. */
  generator: string;
}
