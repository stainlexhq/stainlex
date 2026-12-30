import type { IStatusStore } from '@stainlex/status';

import type {
  IStatuspageImport,
  IStatuspageImportParts,
} from './interfaces/i-statuspage-import.js';
import { ImportReaderService } from './services/import-reader.service.js';
import { ImportStagingService } from './services/import-staging.service.js';
import { ImportUptimeReaderService } from './services/import-uptime-reader.service.js';
import { pause } from './services/pause.function.js';

/**
 * Builds the import from Statuspage (F50, design part 3 §13).
 *
 * @param store - the status page's database.
 * @param parts - the calls, the clock and the randomness.
 * @returns what reads an account, and what keeps it until the import ends.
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
  return { reader, staging };
}
