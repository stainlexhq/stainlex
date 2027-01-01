import { GlobalTimer, type IHttpRequester } from '@stainlex/monitor';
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
 * How long a store may leave a request without an answer: two tries, so that a person hears of a store that is down in about ten
 * seconds. It is no limit for the whole command.
 */
const storeCallLimits = { requestTimeoutMs: 4_000, maxAttempts: 2 };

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
    pageStoreService: createPageStoreService(options, httpRequester, storeCallLimits),
    validators: {
      siteModel: ajv.compile<ISiteModel>(siteModelSchema),
      emergencyFile: ajv.compile<EmergencyFile>(emergencyFileSchema),
    },
    httpRequester,
    clock: options.clock,
    timer: new GlobalTimer(),
    generator: stainlexVersion,
  });
}
