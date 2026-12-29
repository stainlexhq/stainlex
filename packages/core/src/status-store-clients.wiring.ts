import type { IHttpRequester } from '@stainlex/monitor';
import { GcpMetadataTokenProvider, JsonApiGcsObjectClient } from '@stainlex/monitor-runners';
import { type IPublishTargetSources, StoreCredentialsService } from '@stainlex/status-runners';
import type { IClock } from '@stainlex/writer-kit';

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
