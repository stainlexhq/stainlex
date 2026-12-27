import type { CliCommandMapService } from '../services/cli-command-map.service.js';
import type { CliPackageFilesService } from '../services/cli-package-files.service.js';
import type { CliWriteContextService } from '../services/cli-write-context.service.js';

/** The services the CLI's conformance driver writes its files with, which are the writer's own. */
export interface ICliConformanceParts {
  /** Resolves the commands and the Go modules, as the writer does. */
  cliWriteContextService: CliWriteContextService;
  /** Lists the commands for the driver program. */
  cliCommandMapService: CliCommandMapService;
  /** Writes the CLI's `go.mod` and `go.sum`. */
  cliPackageFilesService: CliPackageFilesService;
}
