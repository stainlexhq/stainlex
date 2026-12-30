import { type IConfigModule, KeyPathService } from '@stainlex/config';
import { extensionCatalogue, honouredExtensions } from '@stainlex/sdk-model';

import { honouredLocalKeys } from './constants/honoured-local-keys.constant.js';
import { migrationRenames } from './constants/migration-renames.constant.js';
import { MigrationClassificationService } from './services/migration-classification.service.js';

/**
 * Wires the key classification alone, for a caller that needs no other part of the package: `stainlex explain <key>`.
 *
 * @param configModule - whose key-ownership registry, honoured-key judgement and edition service it reuses.
 * @returns the classification service, the one `createMigrateModule` uses too.
 */
export function createMigrationClassificationService(
  configModule: IConfigModule,
): MigrationClassificationService {
  return new MigrationClassificationService(
    {
      keyOwnershipRegistryService: configModule.keyOwnershipRegistryService,
      unhonouredKeyReportService: configModule.unhonouredKeyReportService,
      editionService: configModule.editionService,
    },
    new KeyPathService(),
    { honouredLocalKeys, renames: migrationRenames, extensionCatalogue, honouredExtensions },
  );
}
