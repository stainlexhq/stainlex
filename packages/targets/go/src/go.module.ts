import { type ModelNamingService, ModelWireUseService } from '@stainlex/sdk-model';

import { defaultGoToolchain } from './constants/go-conformance-driver.constant.js';
import type { IGoModule } from './interfaces/i-go-module.js';
import type { IGoModelShapeFinderParts } from './interfaces/i-go-model-shape-finder-parts.js';
import type { IGoUnwritableShapeFinderParts } from './interfaces/i-go-unwritable-shape-finder-parts.js';
import type { IGoSharedServices } from './interfaces/i-go-shared-services.js';
import type { IGoWriterParts } from './interfaces/i-go-writer-parts.js';
import { GoBehaviourWarningService } from './services/go-behaviour-warning.service.js';
import { GoClientFileService } from './services/go-client-file.service.js';
import { GoClientOptionsService } from './services/go-client-options.service.js';
import { GoCredentialOptionService } from './services/go-credential-option.service.js';
import { GoNamingService } from './services/go-naming.service.js';
import { GoResourceFileService } from './services/go-resource-file.service.js';
import { GoRuntimeFilesService } from './services/go-runtime-files.service.js';
import { GoServiceRenderer } from './services/go-service-renderer.service.js';
import { GoSecuritySchemeShapeService } from './services/go-security-scheme-shape.service.js';
import { GoModelShapeFinder } from './services/go-model-shape-finder.service.js';
import { GoUnwritableShapeFinder } from './services/go-unwritable-shape-finder.service.js';
import { GoSourceRenderer } from './services/go-source-renderer.service.js';
import { GoSourceService } from './services/go-source.service.js';
import { GoStreamHandlerRenderer } from './services/go-stream-handler-renderer.service.js';
import { GoStreamingMethodService } from './services/go-streaming-method.service.js';
import { ModulePathService } from './services/module-path.service.js';
import { SurfaceSelectionService } from './services/surface-selection.service.js';
import { GoTypeService } from './services/go-type.service.js';
import { createConformanceDriver } from './go-conformance.module.js';
import { createGoLanguageProfile } from './go-documentation.module.js';
import { createGoTestServices } from './go-test.module.js';
import { GoWriter } from './services/go.writer.js';
import { V1ResourceFileService } from './services/v1-resource-file.service.js';
import { V1StructService } from './services/v1-struct.service.js';
import { V1TypeService } from './services/v1-type.service.js';
import { V1UnionService } from './services/v1-union.service.js';
import { ConstantFileService } from './services/constant-file.service.js';
import { NameCollisionService } from './services/name-collision.service.js';
import { SharedFileService } from './services/shared-file.service.js';
import { PaginationFileService } from './services/pagination-file.service.js';
import { V1PaginationFileService } from './services/v1-pagination-file.service.js';
import { V1PaginationSchemeService } from './services/v1-pagination-scheme.service.js';
import { PaginationSchemeService } from './services/pagination-scheme.service.js';
import { ParamStructService } from './services/param-struct.service.js';
import { ParamTypeService } from './services/param-type.service.js';
import { ResponseStructService } from './services/response-struct.service.js';
import { ResponseTypeService } from './services/response-type.service.js';
import { UnionService } from './services/union.service.js';
import { GoSurfacePositionService } from './services/go-surface-position.service.js';
import { GoV1DeclaredNameService } from './services/go-v1-declared-name.service.js';

/**
 * Wires the target-go package (F23, the walking skeleton of M4 task 326, and the v1 types,
 * services and client of M5b tasks 454 and 455): constructs its services and hands the writer and
 * the conformance driver to the composition root.
 *
 * @param modelNamingService - the SDK model's namer, which the Go namer wraps, so Go names and every
 *   other target's agree on casing and singular forms.
 * @param goToolchain - the `GOTOOLCHAIN` the conformance driver compiles on (M5 task 461);
 *   {@link defaultGoToolchain}, `local`, by default.
 * @param repositoryDirectory - where the conformance driver looks for its seeds; its own repository
 *   root by default.
 * @returns the Go writer and its conformance driver, sharing one naming, type and source service.
 *   Every service is stateless between calls, so one instance serves the whole run.
 */
export function createGoModule(
  modelNamingService: ModelNamingService,
  goToolchain: string = defaultGoToolchain,
  repositoryDirectory?: string,
): IGoModule {
  const shared = createSharedServices(modelNamingService);
  const resourceFileServices = createResourceFileServices(shared);
  const { sharedFileService, nameCollisionService } = createSharedFileServices(
    shared,
    resourceFileServices,
  );
  const modulePathService = new ModulePathService();
  const surfaceSelectionService = new SurfaceSelectionService();
  const testServices = createGoTestServices(shared);
  const goWriter = new GoWriter({
    goUnwritableShapeFinder: createUnwritableShapeFinder(shared, {
      sharedFileService,
      nameCollisionService,
      modulePathService,
      surfaceSelectionService,
    }),
    modulePathService,
    surfaceSelectionService,
    ...shared,
    ...resourceFileServices,
    sharedFileService,
    goStreamHandlerRenderer: new GoStreamHandlerRenderer(),
    modelWireUseService: new ModelWireUseService(),
    goSurfacePositionService: new GoSurfacePositionService({
      ...shared,
      goV1DeclaredNameService: new GoV1DeclaredNameService(
        shared.v1TypeService,
        shared.goNamingService,
        shared.goTypeService,
      ),
    }),
    goLanguageProfile: createGoLanguageProfile(
      shared,
      modulePathService,
      surfaceSelectionService,
      testServices.goReadmeExampleService,
    ),
    ...testServices,
  });
  return {
    goWriter,
    goConformanceDriver: createConformanceDriver(
      { ...shared, surfaceSelectionService, goWriter },
      modulePathService,
      goToolchain,
      repositoryDirectory,
    ),
  };
}

/**
 * Builds the unwritable-shape finder with its model finder and behaviour warnings (M5b task 460).
 *
 * @param shared - the services `createGoModule` built once.
 * @param parts - the `shared` package writer, the name-clash check, the module path and surface.
 * @returns the finder.
 */
function createUnwritableShapeFinder(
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

/**
 * Builds the services several writers share, each once.
 *
 * @param modelNamingService - the SDK model's namer, which the Go namer wraps.
 * @returns the shared services.
 */
function createSharedServices(modelNamingService: ModelNamingService): IGoSharedServices {
  const goNamingService = new GoNamingService(modelNamingService);
  const goTypeService = new GoTypeService(goNamingService);
  const goSourceService = new GoSourceService();
  const goSourceRenderer = new GoSourceRenderer(goSourceService);
  const responseTypeService = new ResponseTypeService(goTypeService, goNamingService);
  const unionService = new UnionService(responseTypeService, goSourceService);
  const v1TypeService = new V1TypeService(goNamingService, goTypeService);
  const responseStructService = new ResponseStructService(
    responseTypeService,
    goTypeService,
    unionService,
    goSourceService,
  );
  const paramTypeService = new ParamTypeService(
    responseTypeService,
    goTypeService,
    goNamingService,
  );
  const paramStructService = new ParamStructService({
    paramTypeService,
    responseTypeService,
    responseStructService,
    responseDeclaredNameService: responseStructService.responseDeclaredNameService,
    goNamingService,
    goTypeService,
    goSourceService,
  });
  return {
    unionService,
    responseStructService,
    responseDeclaredNameService: responseStructService.responseDeclaredNameService,
    paramStructService,
    ...createFileWriterServices({
      goNamingService,
      goTypeService,
      goSourceService,
      goSourceRenderer,
      responseTypeService,
    }),
    goNamingService,
    goTypeService,
    goSourceService,
    goSourceRenderer,
    v1TypeService,
    v1PaginationSchemeService: new V1PaginationSchemeService(goNamingService, v1TypeService),
    responseTypeService,
    paramTypeService,
    goStreamingMethodService: new GoStreamingMethodService(
      goNamingService,
      goTypeService,
      responseTypeService,
    ),
  };
}

/**
 * Builds the shared services that write whole files: the constants file, the client file, the
 * runtime files and the pagination package, with the pagination scheme it is written from (moved
 * here in M18 task 1342 to keep `createSharedServices` under the function cap).
 *
 * @param services - the shared namer, type mappers and source services the writers use.
 * @returns the four file writers and the pagination scheme.
 */
function createFileWriterServices(
  services: Pick<
    IGoSharedServices,
    | 'goNamingService'
    | 'goTypeService'
    | 'goSourceService'
    | 'goSourceRenderer'
    | 'responseTypeService'
  >,
): Pick<
  IGoSharedServices,
  | 'constantFileService'
  | 'goClientFileService'
  | 'goRuntimeFilesService'
  | 'paginationSchemeService'
  | 'paginationFileService'
> {
  const { goNamingService, goTypeService, goSourceService, goSourceRenderer, responseTypeService } =
    services;
  const paginationSchemeService = new PaginationSchemeService(
    goNamingService,
    goTypeService,
    responseTypeService,
  );
  return {
    paginationSchemeService,
    paginationFileService: new PaginationFileService(paginationSchemeService, goSourceService),
    constantFileService: new ConstantFileService(
      goSourceService,
      goTypeService,
      responseTypeService,
    ),
    goClientFileService: new GoClientFileService(
      goNamingService,
      goSourceService,
      goSourceRenderer,
      new GoClientOptionsService(goNamingService, new GoCredentialOptionService(goNamingService)),
    ),
    goRuntimeFilesService: new GoRuntimeFilesService(goSourceService),
  };
}

/**
 * Builds the `shared` package's writer and the name-clash check that reads its models, which need
 * the resource file writer the shared services do not hold.
 *
 * @param shared - the services `createGoModule` built once.
 * @param resourceFileServices - the v2 and v1 resource file writers, which write a model's declarations.
 * @returns the two services.
 */
function createSharedFileServices(
  shared: IGoSharedServices,
  resourceFileServices: Pick<IGoWriterParts, 'goResourceFileService' | 'v1ResourceFileService'>,
): Pick<IGoModelShapeFinderParts, 'sharedFileService'> &
  Pick<IGoUnwritableShapeFinderParts, 'nameCollisionService'> {
  const sharedFileService = new SharedFileService(
    resourceFileServices.goResourceFileService,
    shared.goSourceService,
    shared.goTypeService,
    resourceFileServices.v1ResourceFileService,
  );
  return {
    sharedFileService,
    nameCollisionService: new NameCollisionService({ ...shared, sharedFileService }),
  };
}

/**
 * Builds the two resource file writers, v2's and v1's, and the services only they use: the shared
 * service renderer, and v1's struct and union writers (M5b tasks 454 and 455).
 *
 * @param shared - the services `createGoModule` built once.
 * @returns the writers, as the writer's parts name them.
 */
function createResourceFileServices(
  shared: IGoSharedServices,
): Pick<
  IGoWriterParts,
  'goResourceFileService' | 'v1ResourceFileService' | 'v1PaginationFileService'
> {
  const {
    goNamingService,
    goSourceService,
    goSourceRenderer,
    v1TypeService,
    goTypeService,
    responseTypeService,
    paramStructService,
    unionService,
    responseStructService,
    v1PaginationSchemeService,
  } = shared;
  const goServiceRenderer = new GoServiceRenderer(shared);
  const v1UnionService = new V1UnionService(goSourceService);
  const v1StructService = new V1StructService(
    v1TypeService,
    v1UnionService,
    goSourceRenderer,
    goSourceService,
  );
  return {
    goResourceFileService: new GoResourceFileService({
      goNamingService,
      paramStructService,
      responseTypeService,
      responseStructService,
      unionService,
      goSourceService,
      goServiceRenderer,
    }),
    v1ResourceFileService: new V1ResourceFileService({
      goNamingService,
      v1TypeService,
      goTypeService,
      goServiceRenderer,
      v1StructService,
      v1UnionService,
      goSourceService,
    }),
    v1PaginationFileService: new V1PaginationFileService(
      v1PaginationSchemeService,
      v1StructService,
      goSourceRenderer,
      goSourceService,
    ),
  };
}
