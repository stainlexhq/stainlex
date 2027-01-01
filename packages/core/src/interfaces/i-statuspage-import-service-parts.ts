import type { IHttpRequester } from '@stainlex/monitor';
import type { IStatusModule } from '@stainlex/status';
import type { IClosableStatusDatabase } from '@stainlex/status-runners';
import type { IGuardedFetch, IStatusServerModule } from '@stainlex/status-server';

import type { PageStoreService } from '../services/page-store.service.js';

/** What the import on the host is built from. */
export interface IStatuspageImportServiceParts {
  statusModule: IStatusModule;
  serverModule: IStatusServerModule;
  /** Opens the database; it never makes one. */
  openDatabase: (filePath: string) => Promise<IClosableStatusDatabase>;
  /** Opens the public store, which keeps the images. */
  pageStoreService: Pick<PageStoreService, 'open'>;
  /** Fetches the images. */
  guardedFetch: IGuardedFetch;
  /** Calls Statuspage. */
  httpRequester: IHttpRequester;
  /** Reads the key when the command runs. It is kept in no field. */
  readKey: () => string | null;
}
