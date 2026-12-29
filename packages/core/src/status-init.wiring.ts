import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { CheckFileWriterService, type IHttpRequester } from '@stainlex/monitor';
import {
  GcpMetadataTokenProvider,
  JsonApiGcsObjectClient,
  s3StoreVariables,
} from '@stainlex/monitor-runners';
import { createInitStoreCheckService, InitPlanService } from '@stainlex/status';
import { RoutingPublishTarget, StoreCredentialsService } from '@stainlex/status-runners';

import { stainlexVersion } from './constants/stainlex-version.constant.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';
import { EnvService } from './services/env.service.js';
import { StatusInitService } from './services/status-init.service.js';

/**
 * Binds `status init` (F50, design part 1 §0.1) with the writer rooted at the start directory, as `monitor init` has it.
 *
 * @param options - the front end's clock, randomness and start directory.
 * @param httpRequester - opens the public address and Cloud Storage.
 * @returns the service. It is loaded only when the command runs, since it brings the adapters of the stores.
 */
export function createStatusInitService(
  options: ICoreOptions,
  httpRequester: IHttpRequester,
): StatusInitService {
  const startDirectory = options.startDirectory ?? '.';
  const fileWriterService = new CheckFileWriterService(startDirectory);
  return new StatusInitService({
    initPlanService: new InitPlanService({
      composeTemplate: readFileSync(
        fileURLToPath(new URL('../../status/templates/compose.yml', import.meta.url)),
        'utf8',
      ),
      stainlexVersion,
      storeKeyVariables: s3StoreVariables,
      regionVariable: s3StoreVariables.page.region,
      checkRenderer: fileWriterService,
    }),
    initStoreCheckService: createInitStoreCheckService(httpRequester, options.random),
    fileWriterService,
    storeVariables: new EnvService().resolveStatusStoreVariables(),
    openStore: (address, variables) =>
      new RoutingPublishTarget(address, {
        s3Client: new StoreCredentialsService({ read: () => variables }).createS3Client('page'),
        gcsClient: new JsonApiGcsObjectClient(
          httpRequester,
          new GcpMetadataTokenProvider(httpRequester, options.clock),
        ),
        startDirectory,
      }),
  });
}
