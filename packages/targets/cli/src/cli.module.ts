import type { ModelNamingService } from '@stainlex/sdk-model';
import {
  GoNamingService,
  ModulePathService,
  SurfaceSelectionService,
} from '@stainlex/target-go/naming';

import type { ICliModule } from './interfaces/i-cli-module.js';
import { CliConformanceDriver } from './services/cli.conformance-driver.js';
import { CliModuleIdentityService } from './services/cli-module-identity.service.js';
import { CliLanguageProfile } from './services/cli.language-profile.js';
import { CliShapeFinder } from './services/cli-shape-finder.service.js';
import { CliSkeletonService } from './services/cli-skeleton.service.js';
import { CliWriter } from './services/cli.writer.js';

/**
 * Wires the target-cli package (F30; M8 task 713, with M10 task 790's interface): the preview CLI
 * writer and its conformance driver.
 *
 * @param modelNamingService - the SDK model's namer, which the Go namer (`@stainlex/target-go/naming`)
 *   wraps so the CLI names what the Go SDK wrote.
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
  const modulePathService = new ModulePathService();
  const cliSkeletonService = new CliSkeletonService(
    new GoNamingService(modelNamingService),
    new SurfaceSelectionService(),
    modulePathService,
  );
  return {
    cliWriter: new CliWriter(
      new CliLanguageProfile(),
      new CliShapeFinder(new CliModuleIdentityService(modulePathService)),
      cliSkeletonService,
    ),
    cliConformanceDriver: new CliConformanceDriver(
      goToolchain ?? null,
      repositoryDirectory ?? null,
      cliSkeletonService,
      modulePathService,
    ),
  };
}
