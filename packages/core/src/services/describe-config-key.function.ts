import { type IConfigModule, keyOwnership } from '@stainlex/config';
import { createMigrationClassificationService, MigrationKeyStatus } from '@stainlex/migrate';

import type { IConfigKeyClassification } from '../interfaces/i-config-key-classification.js';

/**
 * Classifies one config key path through the migrate classification (M11 task 845).
 *
 * @param configModule - its key ownership registry suggests the nearest documented key.
 * @param keyPath - the key, as a config writes it.
 * @returns the classification, with the owner's phase from the generated key ownership.
 */
export function describeConfigKey(
  configModule: IConfigModule,
  keyPath: string,
): IConfigKeyClassification {
  const classified = createMigrationClassificationService(configModule).classifyKey(keyPath);
  const isUndocumented = classified.status === MigrationKeyStatus.undocumented;
  return {
    keyPath,
    status: classified.status,
    owner: classified.owner,
    phase: keyOwnership.find(({ feature }) => feature === classified.owner)?.phase ?? null,
    diagnosticCode: classified.diagnosticCode,
    replacement: classified.replacement,
    nearestDocumentedKey: isUndocumented
      ? configModule.keyOwnershipRegistryService.nearestDocumentedKey(keyPath)
      : null,
  };
}
