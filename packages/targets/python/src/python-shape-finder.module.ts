import type { IPythonScopeParts } from './interfaces/i-python-scope-parts.js';
import type { ITypesFileParts } from './interfaces/i-types-file-parts.js';
import type { ModelFileService } from './services/model-file.service.js';
import { PythonModelShapeFinder } from './services/python-model-shape-finder.service.js';
import { PythonUnwritableShapeFinder } from './services/python-unwritable-shape-finder.service.js';

/**
 * Builds the Python unwritable-shape finder with its model finder, over the writers whose scope it
 * reads.
 *
 * @param typesFileParts - the `types/` services, whose module service names the types packages.
 * @param modelFileService - writes the models, which the finder and its model finder read.
 * @param parts - the layout, the params, resource and pagination writers and the auth and webhook
 *   scopes the finder reads.
 * @returns the finder.
 */
export function createUnwritableShapeFinder(
  typesFileParts: ITypesFileParts,
  modelFileService: ModelFileService,
  parts: Omit<
    IPythonScopeParts,
    'modelFileService' | 'pythonModelShapeFinder' | 'typesModuleService'
  >,
): PythonUnwritableShapeFinder {
  return new PythonUnwritableShapeFinder({
    ...parts,
    modelFileService,
    pythonModelShapeFinder: new PythonModelShapeFinder(modelFileService, typesFileParts),
    typesModuleService: typesFileParts.typesModuleService,
  });
}
