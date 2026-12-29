import type { IHttpRequester } from '@stainlex/monitor';
import {
  GcpMetadataTokenProvider,
  type IS3CallLimits,
  JsonApiGcsObjectClient,
} from '@stainlex/monitor-runners';
import { type IBackupStore, StoreConditionCheckService } from '@stainlex/status';
import {
  type IPublishTargetSources,
  RoutingPublishTarget,
  StoreCredentialsService,
  type StoreRole,
} from '@stainlex/status-runners';
import type { IClock } from '@stainlex/writer-kit';

import type { ICoreOptions } from './interfaces/i-core-options.js';
import { EnvService } from './services/env.service.js';
import { PageStoreService } from './services/page-store.service.js';

/**
 * Binds the clients one of the status page's stores is opened with (F50, design appendix §B).
 *
 * @param role - what the store is for: each has variables of its own (X-1).
 * @param variables - the variables of the stores.
 * @param httpRequester - calls Cloud Storage.
 * @param clock - the only source of now, for the age of Google's token.
 * @returns the clients; neither makes a call before the store is used.
 */
export function createStatusStoreClients(
  role: StoreRole,
  variables: Readonly<Record<string, string>>,
  httpRequester: IHttpRequester,
  clock: IClock,
): Pick<IPublishTargetSources, 's3Client' | 'gcsClient'> {
  return {
    s3Client: new StoreCredentialsService({ read: () => variables }).createS3Client(role),
    gcsClient: new JsonApiGcsObjectClient(
      httpRequester,
      new GcpMetadataTokenProvider(httpRequester, clock),
    ),
  };
}

/**
 * Binds what opens the private store of the backups, with the variables of its own.
 *
 * @param options - the front end's clock.
 * @param variables - the variables of the stores.
 * @param httpRequester - calls Cloud Storage.
 * @returns opens the store of an address; the folder is the one that a relative address is in. No call is made yet.
 */
export function createBackupStoreOpener(
  { clock }: Pick<ICoreOptions, 'clock'>,
  variables: Readonly<Record<string, string>>,
  httpRequester: IHttpRequester,
): (address: string, startDirectory: string) => IBackupStore {
  return (address, startDirectory) =>
    new RoutingPublishTarget(address, {
      ...createStatusStoreClients('backup', variables, httpRequester, clock),
      startDirectory,
    });
}

/**
 * Binds what opens the public store of a status page, with the variables of the environment.
 *
 * @param options - the front end's clock and randomness.
 * @param httpRequester - calls Cloud Storage.
 * @param limits - how long a call of S3 may take, where somebody waits for it.
 * @returns the service.
 */
export function createPageStoreService(
  { clock, random }: Pick<ICoreOptions, 'clock' | 'random'>,
  httpRequester: IHttpRequester,
  limits?: IS3CallLimits,
): PageStoreService {
  const storeVariables = new EnvService().resolveStatusStoreVariables();
  const credentials = new StoreCredentialsService({
    read: (): typeof storeVariables => storeVariables,
  });
  return new PageStoreService(
    credentials,
    new StoreConditionCheckService(random),
    (address, startDirectory) =>
      new RoutingPublishTarget(address, {
        ...createStatusStoreClients('page', storeVariables, httpRequester, clock),
        s3Client: credentials.createS3Client('page', limits),
        startDirectory,
      }),
  );
}
