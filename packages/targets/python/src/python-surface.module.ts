import type { IPythonWriterParts } from './interfaces/i-python-writer-parts.js';
import type { PythonLayoutService } from './services/python-layout.service.js';
import type { PythonNamingService } from './services/python-naming.service.js';
import { PythonSurfacePositionService } from './services/python-surface-position.service.js';

/**
 * Wires the writer's surface-positions sidecar writer (F41, design 3 §10.2).
 *
 * @param pythonLayoutService - places the written modules.
 * @param pythonNamingService - names the written members.
 * @returns the part, for the writer's parts to spread.
 */
export function createSurfaceParts(
  pythonLayoutService: PythonLayoutService,
  pythonNamingService: PythonNamingService,
): Pick<IPythonWriterParts, 'pythonSurfacePositionService'> {
  return {
    pythonSurfacePositionService: new PythonSurfacePositionService(
      pythonLayoutService,
      pythonNamingService,
    ),
  };
}
