import type { IStatusStore } from '@stainlex/status';

import type {
  IStatuspageImport,
  IStatuspageImportParts,
} from './interfaces/i-statuspage-import.js';
import { ImportChoiceService } from './services/import-choice.service.js';
import { ImportConsentService } from './services/import-consent.service.js';
import { ImportFactsService } from './services/import-facts.service.js';
import { ImportLeaseService } from './services/import-lease.service.js';
import { ImportLeaverService } from './services/import-leaver.service.js';
import { ImportPreviewService } from './services/import-preview.service.js';
import { ImportReaderService } from './services/import-reader.service.js';
import { ImportStagingService } from './services/import-staging.service.js';
import { ImportSubscriberService } from './services/import-subscriber.service.js';
import { ImportUptimeReaderService } from './services/import-uptime-reader.service.js';
import { pause } from './services/pause.function.js';
import { SubscriberArrivalService } from './services/subscriber-arrival.service.js';

/**
 * Builds the import from Statuspage (F50, design part 3 §13).
 *
 * @param store - the status page's database.
 * @param parts - the calls, the clock, the randomness and the secrets.
 * @returns what reads an account, what keeps it until the import ends, what says beforehand what the
 *   import will do, and what brings the subscribers over.
 */
export function createStatuspageImport(
  store: IStatusStore,
  { clock, httpRequester, random, secretSource }: IStatuspageImportParts,
): IStatuspageImport {
  const staging = new ImportStagingService(store, clock, random);
  const uptimes = new ImportUptimeReaderService(staging, clock);
  const reader = new ImportReaderService(store.leases, staging, uptimes, {
    ...{ clock, httpRequester, pause },
  });
  const choices = new ImportChoiceService(staging);
  const subscribers = new ImportSubscriberService(
    {
      ...{ store, staging, choices, clock, random, consents: new ImportConsentService() },
      arrivals: new SubscriberArrivalService(store, clock, secretSource),
      importLease: new ImportLeaseService(store.leases),
    },
    new ImportLeaverService(store, staging, clock),
  );
  const facts = new ImportFactsService(store.reader, staging, subscribers);
  return { reader, staging, choices, subscribers, previews: new ImportPreviewService(facts) };
}
