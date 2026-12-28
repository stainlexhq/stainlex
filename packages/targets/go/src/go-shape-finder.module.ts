import { GoBehaviourWarningService } from './services/go-behaviour-warning.service.js';
import { GoModelShapeFinder } from './services/go-model-shape-finder.service.js';
import { GoSecuritySchemeShapeService } from './services/go-security-scheme-shape.service.js';
import { GoUnwritableShapeFinder } from './services/go-unwritable-shape-finder.service.js';
import type { IGoModelShapeFinderParts } from './interfaces/i-go-model-shape-finder-parts.js';
import type { IGoSharedServices } from './interfaces/i-go-shared-services.js';
import type { IGoUnwritableShapeFinderParts } from './interfaces/i-go-unwritable-shape-finder-parts.js';

/**
 * Builds the unwritable-shape finder with its model finder and behaviour warnings (M5b task 460).
 *
 * @param shared - the services `createGoModule` built once.
 * @param parts - the `shared` package writer, the name-clash check, the module path and surface.
 * @returns the finder.
 */
export function createUnwritableShapeFinder(
  shared: IGoSharedServices,
  parts: Pick<
    IGoUnwritableShapeFinderParts,
    'nameCollisionService' | 'modulePathService' | 'surfaceSelectionService'
  > &
    Pick<IGoModelShapeFinderParts, 'sharedFileService'>,
): GoUnwritableShapeFinder {
  const { goNamingService, v1TypeService, responseTypeService, paramTypeService } = shared;
  return new GoUnwritableShapeFinder({
    ...parts,
    goTypeService: shared.goTypeService,
    v1TypeService,
    responseTypeService,
    paramTypeService,
    paginationSchemeService: shared.paginationSchemeService,
    v1PaginationSchemeService: shared.v1PaginationSchemeService,
    goStreamingMethodService: shared.goStreamingMethodService,
    goNamingService,
    goSecuritySchemeShapeService: new GoSecuritySchemeShapeService(),
    goModelShapeFinder: new GoModelShapeFinder({
      sharedFileService: parts.sharedFileService,
      v1TypeService,
      responseTypeService,
      paramTypeService,
      goNamingService,
    }),
    goBehaviourWarningService: new GoBehaviourWarningService({
      v1TypeService,
      goNamingService,
      surfaceSelectionService: parts.surfaceSelectionService,
    }),
  });
}
