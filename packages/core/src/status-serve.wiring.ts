import type { IHttpRequester } from '@stainlex/monitor';
import type { IStatusModule } from '@stainlex/status';
import {
  createStatusRunnersModule,
  NodeDnsLookup,
  RoutingPublishTarget,
  StoreCredentialsService,
} from '@stainlex/status-runners';
// Not from the entry point: it loads the server, which writing without the admin must do without.
import { NodeGuardedFetchService } from '@stainlex/status-runners/guarded-fetch';
import type { IStatusServerModule } from '@stainlex/status-server';

import { stainlexVersion } from './constants/stainlex-version.constant.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';
import { EnvService } from './services/env.service.js';
import { StatusServeService } from './services/status-serve.service.js';
import { createDoctorSourcesFactory } from './status-doctor.wiring.js';
import { compileEmergencyFileSchema, compileSiteModelSchema } from './status-schemas.wiring.js';
import {
  createBackupStoreOpener,
  createPageStoreService,
  createStatusStoreClients,
} from './status-store-clients.wiring.js';

/**
 * Binds `status serve` (F50, design part 1 §1).
 *
 * @param options - the front end's clock and randomness.
 * @param httpRequester - calls Slack, the heartbeat and Cloud Storage.
 * @param statusModule - the rules and the publisher.
 * @param serverModule - the admin and the tick.
 * @returns the service. It is loaded only when the command runs, since it brings the adapters of the stores.
 */
export function createStatusServeService(
  options: ICoreOptions,
  httpRequester: IHttpRequester,
  statusModule: IStatusModule,
  serverModule: IStatusServerModule,
): StatusServeService {
  const storeVariables = new EnvService().resolveStatusStoreVariables();
  return new StatusServeService({
    statusModule,
    serverModule,
    runnersModule: createStatusRunnersModule(),
    pageStoreService: createPageStoreService(options, httpRequester),
    storeCredentialsService: new StoreCredentialsService({ read: () => storeVariables }),
    openHistoryStore: (address, startDirectory) =>
      new RoutingPublishTarget(address, {
        ...createStatusStoreClients('monitorHistory', storeVariables, httpRequester, options.clock),
        startDirectory,
      }),
    openBackupStore: createBackupStoreOpener(options, storeVariables, httpRequester),
    isSiteModel: compileSiteModelSchema(),
    createDoctorSources: createDoctorSourcesFactory(options, httpRequester),
    guardedFetch: new NodeGuardedFetchService(new NodeDnsLookup(), stainlexVersion),
    httpRequester,
    clock: options.clock,
    generator: stainlexVersion,
    isEmergencyFile: compileEmergencyFileSchema(),
  });
}
