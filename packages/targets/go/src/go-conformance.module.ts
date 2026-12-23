import type { IGoDriverFileParts } from './interfaces/i-go-driver-file-parts.js';
import type { IGoSharedServices } from './interfaces/i-go-shared-services.js';
import { GoDriverCallService } from './services/go-driver-call.service.js';
import { GoDriverFileService } from './services/go-driver-file.service.js';
import { GoDriverParamsService } from './services/go-driver-params.service.js';
import { GoConformanceDriver } from './services/go.conformance-driver.js';
import type { ModulePathService } from './services/module-path.service.js';

/**
 * Builds the conformance driver (`createGoModule` calls it), with the writer of its `calls.go` and its call cases (M5 task 461).
 *
 * @param parts - the writer's naming, result-type and surface services, its source service, and
 *   the writer, whose written model `calls.go` is written from.
 * @param modulePathService - names the SDK's module.
 * @param goToolchain - the `GOTOOLCHAIN` the driver compiles on.
 * @param repositoryDirectory - where the driver looks for its seeds, or `undefined` for its own repository root.
 * @returns the driver.
 */
export function createConformanceDriver(
  parts: IGoDriverFileParts & Pick<IGoSharedServices, 'goSourceService'>,
  modulePathService: ModulePathService,
  goToolchain: string,
  repositoryDirectory: string | undefined,
): GoConformanceDriver {
  return new GoConformanceDriver(
    {
      goDriverFileService: new GoDriverFileService(
        parts,
        new GoDriverCallService(parts, new GoDriverParamsService(parts)),
      ),
      goSourceService: parts.goSourceService,
      modulePathService,
    },
    goToolchain,
    repositoryDirectory,
  );
}
