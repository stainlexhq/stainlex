import { KeyPathService } from '@stainlex/config';
import { CheckFileDiagnosticService } from '@stainlex/monitor';
import type { YamlSourceService } from '@stainlex/source-positions';

import type { IStatusConfigValidators } from './interfaces/i-status-config-validators.js';
import type { IStoreEndpointVariables } from './interfaces/i-store-endpoint-variables.js';
import { StatusConfigFaultService } from './services/status-config-fault.service.js';
import { StatusConfigPartsService } from './services/status-config-parts.service.js';
import { StatusConfigService } from './services/status-config.service.js';

/**
 * Builds the reader of `status.yml` over its services: the one place it is constructed, for core and the specs.
 *
 * @param yamlSourceService - parses the file with source positions.
 * @param validators - the file's compiled schemas, which core compiles.
 * @param storeEndpointVariables - the environment variable of each store's S3 endpoint.
 * @returns the reader.
 */
export function createStatusConfigService(
  yamlSourceService: YamlSourceService,
  validators: IStatusConfigValidators,
  storeEndpointVariables: IStoreEndpointVariables,
): StatusConfigService {
  return new StatusConfigService(
    yamlSourceService,
    new CheckFileDiagnosticService(new KeyPathService()),
    new StatusConfigFaultService(validators, storeEndpointVariables),
    new StatusConfigPartsService(validators.rightParts),
  );
}
