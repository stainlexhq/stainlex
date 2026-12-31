import type { IStatusStore } from '@stainlex/status';

import type {
  IStatuspageImport,
  IStatuspageImportParts,
} from './interfaces/i-statuspage-import.js';
import { ImportChoiceService } from './services/import-choice.service.js';
import { ImportFactsService } from './services/import-facts.service.js';
import { ImportPreviewService } from './services/import-preview.service.js';
import { ImportReaderService } from './services/import-reader.service.js';
import { ImportStagingService } from './services/import-staging.service.js';
import { ImportUptimeReaderService } from './services/import-uptime-reader.service.js';
import { pause } from './services/pause.function.js';

/**
 * Builds the import from Statuspage (F50, design part 3 §13).
 *
 * @param store - the status page's database.
 * @param parts - the calls, the clock and the randomness.
 * @returns what reads an account, what keeps it until the import ends, and what says beforehand what the import will do.
 */
export function createStatuspageImport(
  store: IStatusStore,
  { clock, httpRequester, random }: IStatuspageImportParts,
): IStatuspageImport {
  const staging = new ImportStagingService(store, clock, random);
  const uptimes = new ImportUptimeReaderService(staging, clock);
  const reader = new ImportReaderService(store.leases, staging, uptimes, {
    ...{ clock, httpRequester, pause },
  });
  const previews = new ImportPreviewService(new ImportFactsService(store.reader, staging));
  return { reader, staging, previews, choices: new ImportChoiceService(staging) };
}
