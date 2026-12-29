import { KeyPathService } from '@stainlex/config';
import { CheckFileDiagnosticService } from '@stainlex/monitor';
import type { YamlSourceService } from '@stainlex/source-positions';

import type { IStatusConfigValidators } from './interfaces/i-status-config-validators.js';
import { StatusConfigFaultService } from './services/status-config-fault.service.js';
import { StatusConfigPartsService } from './services/status-config-parts.service.js';
import { StatusConfigService } from './services/status-config.service.js';

/**
 * Builds the reader of `status.yml` over its services: the one place it is constructed, for core and the specs.
 *
 * @param yamlSourceService - parses the file with source positions.
 * @param validators - the file's compiled schemas, which core compiles.
 * @returns the reader.
 */
export function createStatusConfigService(
  yamlSourceService: YamlSourceService,
  validators: IStatusConfigValidators,
): StatusConfigService {
  return new StatusConfigService(
    yamlSourceService,
    new CheckFileDiagnosticService(new KeyPathService()),
    new StatusConfigFaultService(validators),
    new StatusConfigPartsService(validators.rightParts),
  );
}
