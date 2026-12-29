import { s3StoreVariables } from '@stainlex/monitor-runners';
import type { YamlSourceService } from '@stainlex/source-positions';
import {
  createStatusConfigService,
  type IStatusConfig,
  type StatusConfigService,
  statusConfigPartsSchema,
  statusConfigSchema,
  statusConfigValidatorOptions,
} from '@stainlex/status';
import { Ajv } from 'ajv';

/**
 * Binds the reader of `status.yml` (F50, design appendix §B): compiles its schemas, which `@stainlex/status` cannot do
 * itself, since Workers forbid the `new Function` that Ajv compiles with.
 *
 * @param yamlSourceService - parses the file with source positions.
 * @returns the reader, over the schema that `status schema` prints.
 */
export function createStatusConfigReader(
  yamlSourceService: YamlSourceService,
): StatusConfigService {
  const ajv = new Ajv(statusConfigValidatorOptions);
  return createStatusConfigService(
    yamlSourceService,
    {
      wholeFile: ajv.compile<IStatusConfig>(statusConfigSchema),
      rightParts: ajv.compile<IStatusConfig>(statusConfigPartsSchema),
    },
    {
      page: s3StoreVariables.page.endpoint,
      backup: s3StoreVariables.backup.endpoint,
      monitorHistory: s3StoreVariables.monitorHistory.endpoint,
    },
  );
}
