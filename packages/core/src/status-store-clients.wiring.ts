import type { IHttpRequester } from '@stainlex/monitor';
import { GcpMetadataTokenProvider, JsonApiGcsObjectClient } from '@stainlex/monitor-runners';
import { StoreConditionCheckService } from '@stainlex/status';
import {
  type IPublishTargetSources,
  RoutingPublishTarget,
  StoreCredentialsService,
} from '@stainlex/status-runners';
import type { IClock } from '@stainlex/writer-kit';

import type { ICoreOptions } from './interfaces/i-core-options.js';
import { EnvService } from './services/env.service.js';
import { PageStoreService } from './services/page-store.service.js';

/**
 * Binds the clients a status page's public store is opened with (F50, design appendix §B).
 *
 * @param variables - the variables of the stores.
 * @param httpRequester - calls Cloud Storage.
 * @param clock - the only source of now, for the age of Google's token.
 * @returns the clients; neither makes a call before the store is used.
 */
export function createPageStoreClients(
  variables: Readonly<Record<string, string>>,
  httpRequester: IHttpRequester,
  clock: IClock,
): Pick<IPublishTargetSources, 's3Client' | 'gcsClient'> {
  return {
    s3Client: new StoreCredentialsService({ read: () => variables }).createS3Client('page'),
    gcsClient: new JsonApiGcsObjectClient(
      httpRequester,
      new GcpMetadataTokenProvider(httpRequester, clock),
    ),
  };
}

/**
 * Binds what opens the public store of a status page, with the variables of the environment.
 *
 * @param options - the front end's clock and randomness.
 * @param httpRequester - calls Cloud Storage.
 * @returns the service.
 */
export function createPageStoreService(
  { clock, random }: Pick<ICoreOptions, 'clock' | 'random'>,
  httpRequester: IHttpRequester,
): PageStoreService {
  const storeVariables = new EnvService().resolveStatusStoreVariables();
  return new PageStoreService(
    new StoreCredentialsService({ read: () => storeVariables }),
    new StoreConditionCheckService(random),
    (address, startDirectory) =>
      new RoutingPublishTarget(address, {
        ...createPageStoreClients(storeVariables, httpRequester, clock),
        startDirectory,
      }),
  );
}
