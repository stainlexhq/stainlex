import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import { readImportSource } from './import-source.function.js';
import type { ImportStagingService } from './import-staging.service.js';

/**
 * Finds out which service an import is from, for whatever writes it and has to name that service.
 *
 * @param staging - has the row of the import.
 * @param importId - the import.
 * @returns the service.
 */
export async function findImportSource(
  staging: Pick<ImportStagingService, 'list'>,
  importId: string,
): Promise<ImportSource> {
  const [start] = await staging.list(importId, ImportItemKind.import, '', 1);
  return readImportSource(start?.document ?? {});
}
