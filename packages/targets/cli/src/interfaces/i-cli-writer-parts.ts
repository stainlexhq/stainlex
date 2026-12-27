import type { CliEntryPointService } from '../services/cli-entry-point.service.js';
import type { CliPackageFilesService } from '../services/cli-package-files.service.js';
import type { CliResourceFileService } from '../services/cli-resource-file.service.js';
import type { CliRootCommandService } from '../services/cli-root-command.service.js';
import type { CliRuntimeFilesService } from '../services/cli-runtime-files.service.js';
import type { CliShapeFinder } from '../services/cli-shape-finder.service.js';
import type { CliTestFileService } from '../services/cli-test-file.service.js';
import type { CliWriteContextService } from '../services/cli-write-context.service.js';
import type { CliLanguageProfile } from '../services/cli.language-profile.js';

/** The services the CLI writer assembles a CLI from (M10 task 816). */
export interface ICliWriterParts {
  /** Writes the CLI's snippets, its README and its contributing guide. */
  cliLanguageProfile: CliLanguageProfile;
  /** Finds what the CLI cannot write. */
  cliShapeFinder: CliShapeFinder;
  /** Resolves what every file is written from. */
  cliWriteContextService: CliWriteContextService;
  /** Writes `cmd.go`. */
  cliRootCommandService: CliRootCommandService;
  /** Writes `main.go` and `version.go`. */
  cliEntryPointService: CliEntryPointService;
  /** Writes each resource's commands. */
  cliResourceFileService: CliResourceFileService;
  /** Writes the tests of each resource's commands. */
  cliTestFileService: CliTestFileService;
  /** Writes `go.mod`, `go.sum` and the scripts. */
  cliPackageFilesService: CliPackageFilesService;
  /** Writes the fixed runtime and `clientoptions.go`. */
  cliRuntimeFilesService: CliRuntimeFilesService;
}
