import type { IHttpRequester } from '@stainlex/monitor';
import {
  type EmergencyFile,
  emergencyFileSchema,
  type ISiteModel,
  type IStatusModule,
  siteModelSchema,
} from '@stainlex/status';
import { Ajv } from 'ajv';

import { stainlexVersion } from './constants/stainlex-version.constant.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';
import { StatusEmergencyService } from './services/status-emergency.service.js';
import { createPageStoreService } from './status-store-clients.wiring.js';

/**
 * Binds what writes to the page without the admin (F50, design part 1 §5.4). It reads no variable but the store's.
 *
 * @param options - the front end's clock and randomness.
 * @param httpRequester - reads the public page when it moves, and calls Cloud Storage.
 * @param statusModule - the rules and the writer.
 * @returns the service. It is loaded only when a command runs, since it brings the adapters of the stores.
 */
export function createStatusEmergencyService(
  options: ICoreOptions,
  httpRequester: IHttpRequester,
  statusModule: IStatusModule,
): StatusEmergencyService {
  const ajv = new Ajv();
  return new StatusEmergencyService({
    statusModule,
    pageStoreService: createPageStoreService(options, httpRequester),
    validators: {
      siteModel: ajv.compile<ISiteModel>(siteModelSchema),
      emergencyFile: ajv.compile<EmergencyFile>(emergencyFileSchema),
    },
    httpRequester,
    clock: options.clock,
    generator: stainlexVersion,
  });
}
