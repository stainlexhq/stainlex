import type { IHttpRequester } from '@stainlex/monitor';
import { GcpMetadataTokenProvider, JsonApiGcsObjectClient } from '@stainlex/monitor-runners';
import {
  type IPublishTargetSources,
  StoreCredentialsService,
  type StoreRole,
} from '@stainlex/status-runners';
import type { IClock } from '@stainlex/writer-kit';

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
