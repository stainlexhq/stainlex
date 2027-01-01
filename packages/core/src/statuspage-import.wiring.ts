import type { IHttpRequester } from '@stainlex/monitor';
import type { IStatusModule } from '@stainlex/status';
import { createStatusRunnersModule, NodeDnsLookup } from '@stainlex/status-runners';
// Not from the entry point: it loads the server, which writing without the admin must do without.
import { NodeGuardedFetchService } from '@stainlex/status-runners/guarded-fetch';
import type { IStatusServerModule } from '@stainlex/status-server';

import { stainlexVersion } from './constants/stainlex-version.constant.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';
import { EnvService } from './services/env.service.js';
import { StatuspageImportService } from './services/statuspage-import.service.js';
import { createPageStoreService } from './status-store-clients.wiring.js';

/**
 * Binds `status import statuspage` (F50, design appendix §C).
 *
 * @param options - the front end's clock and randomness.
 * @param httpRequester - calls Statuspage, and Cloud Storage.
 * @param statusModule - the rules of the page.
 * @param serverModule - the admin, which has the import.
 * @returns the service. It is loaded only when the command runs.
 */
export function createStatuspageImportService(
  options: ICoreOptions,
  httpRequester: IHttpRequester,
  statusModule: IStatusModule,
  serverModule: IStatusServerModule,
): StatuspageImportService {
  const runnersModule = createStatusRunnersModule();
  return new StatuspageImportService({
    ...{ statusModule, serverModule, httpRequester },
    openDatabase: (filePath) => runnersModule.openStatusDatabase(filePath),
    pageStoreService: createPageStoreService(options, httpRequester),
    guardedFetch: new NodeGuardedFetchService(new NodeDnsLookup(), stainlexVersion),
    readKey: () => new EnvService().resolveStatuspageKey(),
  });
}
