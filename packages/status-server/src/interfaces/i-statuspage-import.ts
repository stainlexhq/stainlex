import type { IHttpRequester } from '@stainlex/monitor';
import type { IClock, IRandom } from '@stainlex/writer-kit';

import type { ISecretSource } from '../ports/secret-source.port.js';
import type { ImportChoiceService } from '../services/import-choice.service.js';
import type { ImportPreviewService } from '../services/import-preview.service.js';
import type { ImportReaderService } from '../services/import-reader.service.js';
import type { ImportStagingService } from '../services/import-staging.service.js';
import type { ImportSubscriberService } from '../services/import-subscriber.service.js';

/** What the import from Statuspage works with. */
export interface IStatuspageImportParts {
  /** Calls Statuspage, and follows no redirect to another host. */
  httpRequester: IHttpRequester;
  /** The only source of now. */
  clock: IClock;
  /** For the ids of the imports. */
  random: IRandom;
  /** Makes the tokens of the subscribers' own links. */
  secretSource: ISecretSource;
}

/** The import from Statuspage (F50, design part 3 §13). */
export interface IStatuspageImport {
  /** Reads an account. */
  reader: ImportReaderService;
  /** Keeps what was read until the import ends. */
  staging: ImportStagingService;
  /** Says what an import will do, before it does anything. */
  previews: ImportPreviewService;
  /** Keeps the answer to the one question an import may have. */
  choices: ImportChoiceService;
  /** Brings the subscribers over, once the components are here. */
  subscribers: ImportSubscriberService;
}
