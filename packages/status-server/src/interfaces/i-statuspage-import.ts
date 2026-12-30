import type { IHttpRequester } from '@stainlex/monitor';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { ImportReaderService } from '../services/import-reader.service.js';
import type { ImportStagingService } from '../services/import-staging.service.js';

/** What the import from Statuspage works with. */
export interface IStatuspageImportParts {
  /** Calls Statuspage, and follows no redirect to another host. */
  httpRequester: IHttpRequester;
  /** The only source of now. */
  clock: IClock;
  /** For the ids of the imports. */
  random: IRandom;
}

/** The import from Statuspage (F50, design part 3 §13). */
export interface IStatuspageImport {
  /** Reads an account. */
  reader: ImportReaderService;
  /** Keeps what was read until the import ends. */
  staging: ImportStagingService;
}
