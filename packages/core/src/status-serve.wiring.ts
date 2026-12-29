import type { IHttpRequester } from '@stainlex/monitor';
import { type IStatusModule, StoreConditionCheckService } from '@stainlex/status';
import {
  createStatusRunnersModule,
  RoutingPublishTarget,
  StoreCredentialsService,
} from '@stainlex/status-runners';
import type { IStatusServerModule } from '@stainlex/status-server';

import { stainlexVersion } from './constants/stainlex-version.constant.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';
import { EnvService } from './services/env.service.js';
import { StatusServeService } from './services/status-serve.service.js';
import { createStatusStoreClients } from './status-store-clients.wiring.js';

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
  { clock, random }: ICoreOptions,
  httpRequester: IHttpRequester,
  statusModule: IStatusModule,
  serverModule: IStatusServerModule,
): StatusServeService {
  const storeVariables = new EnvService().resolveStatusStoreVariables();
  return new StatusServeService({
    statusModule,
    serverModule,
    runnersModule: createStatusRunnersModule(),
    storeCredentialsService: new StoreCredentialsService({ read: () => storeVariables }),
    storeConditionCheckService: new StoreConditionCheckService(random),
    openPageStore: (address, startDirectory) =>
      new RoutingPublishTarget(address, {
        ...createStatusStoreClients('page', storeVariables, httpRequester, clock),
        startDirectory,
      }),
    openHistoryStore: (address, startDirectory) =>
      new RoutingPublishTarget(address, {
        ...createStatusStoreClients('monitorHistory', storeVariables, httpRequester, clock),
        startDirectory,
      }),
    httpRequester,
    clock,
    generator: stainlexVersion,
  });
}
