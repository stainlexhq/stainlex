import type { ModelNamingService } from '@stainlex/sdk-model';
import {
  GoNamingService,
  GoSourceService,
  ModulePathService,
  SurfaceSelectionService,
} from '@stainlex/target-go/naming';

import type { ICliModule } from './interfaces/i-cli-module.js';
import type { ICliWriterParts } from './interfaces/i-cli-writer-parts.js';
import { CliClientOptionsService } from './services/cli-client-options.service.js';
import { CliCommandMapService } from './services/cli-command-map.service.js';
import { CliCommandRenderer } from './services/cli-command-renderer.service.js';
import { CliCommandTreeService } from './services/cli-command-tree.service.js';
import { CliConformanceDriver } from './services/cli.conformance-driver.js';
import { CliEntryPointService } from './services/cli-entry-point.service.js';
import { CliFlagMapper } from './services/cli-flag-mapper.service.js';
import { CliFlagTypeService } from './services/cli-flag-type.service.js';
import { CliGoModuleShapeFinder } from './services/cli-go-module-shape-finder.service.js';
import { CliHandlerRenderer } from './services/cli-handler-renderer.service.js';
import { CliLanguageProfile } from './services/cli.language-profile.js';
import { CliModuleIdentityService } from './services/cli-module-identity.service.js';
import { CliPackageFilesService } from './services/cli-package-files.service.js';
import { CliReadmeService } from './services/cli-readme.service.js';
import { CliResourceFileService } from './services/cli-resource-file.service.js';
import { CliRootCommandService } from './services/cli-root-command.service.js';
import { CliRuntimeFilesService } from './services/cli-runtime-files.service.js';
import { CliShapeFinder } from './services/cli-shape-finder.service.js';
import { CliSnippetService } from './services/cli-snippet.service.js';
import { CliTestFileService } from './services/cli-test-file.service.js';
import { CliTestValueService } from './services/cli-test-value.service.js';
import { CliWriteContextService } from './services/cli-write-context.service.js';
import { CliWriter } from './services/cli.writer.js';

/**
 * Builds the services the CLI is assembled from.
 *
 * @param modelNamingService - the SDK model's namer, which the Go namer wraps, so the CLI names what the
 *   Go SDK wrote.
 */
function createWriterParts(modelNamingService: ModelNamingService): ICliWriterParts {
  const goNamingService = new GoNamingService(modelNamingService);
  const surfaceSelectionService = new SurfaceSelectionService();
  const cliModuleIdentityService = new CliModuleIdentityService(new ModulePathService());
  const cliCommandTreeService = new CliCommandTreeService(goNamingService);
  const cliFlagTypeService = new CliFlagTypeService();
  const cliFlagMapper = new CliFlagMapper(modelNamingService, cliFlagTypeService);
  const cliResourceFileService = new CliResourceFileService(
    cliFlagMapper,
    new CliCommandRenderer(cliFlagTypeService),
    new CliHandlerRenderer(goNamingService),
  );
  const cliSnippetService = new CliSnippetService(
    cliCommandTreeService,
    cliFlagMapper,
    cliFlagTypeService,
    surfaceSelectionService,
  );
  return {
    cliLanguageProfile: new CliLanguageProfile(
      cliSnippetService,
      new CliReadmeService(cliModuleIdentityService),
    ),
    cliShapeFinder: new CliShapeFinder(new CliGoModuleShapeFinder(cliModuleIdentityService)),
    cliWriteContextService: new CliWriteContextService(
      cliCommandTreeService,
      cliModuleIdentityService,
      surfaceSelectionService,
    ),
    cliRootCommandService: new CliRootCommandService(),
    cliEntryPointService: new CliEntryPointService(),
    cliResourceFileService,
    cliTestFileService: new CliTestFileService(
      cliResourceFileService,
      new CliTestValueService(),
      modelNamingService,
    ),
    cliPackageFilesService: new CliPackageFilesService(),
    cliRuntimeFilesService: new CliRuntimeFilesService(
      new GoSourceService(),
      new CliClientOptionsService(goNamingService),
    ),
  };
}

/**
 * Wires the target-cli package (F30; M10 task 816): the CLI writer and its conformance driver.
 *
 * @param modelNamingService - the SDK model's namer.
 * @param goToolchain - the `GOTOOLCHAIN` the conformance driver compiles on; the Go driver's default
 *   when absent. Core passes the resolved `GOTOOLCHAIN` (`resolveGoToolchain`), as it does for Go.
 * @param repositoryDirectory - where the conformance driver looks for its seeds; its own repository
 *   root when absent.
 * @returns the CLI writer and its conformance driver.
 */
export function createCliModule(
  modelNamingService: ModelNamingService,
  goToolchain?: string,
  repositoryDirectory?: string,
): ICliModule {
  const parts = createWriterParts(modelNamingService);
  return {
    cliWriter: new CliWriter(parts),
    cliConformanceDriver: new CliConformanceDriver(
      goToolchain ?? null,
      repositoryDirectory ?? null,
      {
        cliWriteContextService: parts.cliWriteContextService,
        cliCommandMapService: new CliCommandMapService(parts.cliResourceFileService),
        cliPackageFilesService: parts.cliPackageFilesService,
      },
    ),
  };
}
