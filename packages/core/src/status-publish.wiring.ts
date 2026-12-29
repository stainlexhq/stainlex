import type { IHttpRequester } from '@stainlex/monitor';
import { type EmergencyFile, emergencyFileSchema, type IStatusModule } from '@stainlex/status';
import { createStatusRunnersModule } from '@stainlex/status-runners';
import { Ajv } from 'ajv';

import { stainlexVersion } from './constants/stainlex-version.constant.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';
import { StatusPublishService } from './services/status-publish.service.js';
import { createPageStoreService } from './status-store-clients.wiring.js';

/**
 * Binds `status publish` and `status preview` (F50, design appendix §C). Neither needs the admin.
 *
 * @param options - the front end's clock and randomness.
 * @param httpRequester - reads the public page, and calls Cloud Storage.
 * @param statusModule - the rules and the publisher.
 * @returns the service. It is loaded only when a command runs, since it brings the adapters of the stores.
 */
export function createStatusPublishService(
  options: ICoreOptions,
  httpRequester: IHttpRequester,
  statusModule: IStatusModule,
): StatusPublishService {
  const runnersModule = createStatusRunnersModule();
  return new StatusPublishService({
    statusModule,
    openDatabase: (filePath) => runnersModule.openStatusDatabase(filePath),
    pageStoreService: createPageStoreService(options, httpRequester),
    httpRequester,
    clock: options.clock,
    generator: stainlexVersion,
    isEmergencyFile: new Ajv().compile<EmergencyFile>(emergencyFileSchema),
  });
}
