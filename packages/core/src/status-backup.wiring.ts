import type { IHttpRequester } from '@stainlex/monitor';
import type { IStatusModule } from '@stainlex/status';
import { createStatusRunnersModule, StoreCredentialsService } from '@stainlex/status-runners';
import type { IStatusServerModule } from '@stainlex/status-server';

import type { ICoreOptions } from './interfaces/i-core-options.js';
import { EnvService } from './services/env.service.js';
import { StatusBackupService } from './services/status-backup.service.js';
import { createBackupStoreOpener } from './status-store-clients.wiring.js';

/**
 * Binds `status backup` (F50, design part 3 §16.2).
 *
 * @param options - the front end's clock and randomness.
 * @param httpRequester - calls Cloud Storage.
 * @param statusModule - the rules of the page.
 * @param serverModule - builds what makes a backup.
 * @returns the service. It is loaded only when the command runs, since it brings the adapters of the stores.
 */
export function createStatusBackupService(
  options: ICoreOptions,
  httpRequester: IHttpRequester,
  statusModule: IStatusModule,
  serverModule: IStatusServerModule,
): StatusBackupService {
  const storeVariables = new EnvService().resolveStatusStoreVariables();
  const runnersModule = createStatusRunnersModule();
  return new StatusBackupService({
    statusModule,
    serverModule,
    openDatabase: (filePath) => runnersModule.openStatusDatabase(filePath),
    openBackupStore: createBackupStoreOpener(options, storeVariables, httpRequester),
    storeCredentialsService: new StoreCredentialsService({ read: () => storeVariables }),
  });
}
