import type { IOwnedOutputParts } from './interfaces/i-owned-output-parts.js';
import type { IFileSystem } from './ports/file-system.port.js';
import { OwnedFileRecordService } from './services/owned-file-record.service.js';
import { OwnedFileSyncService } from './services/owned-file-sync.service.js';
import { OwnedOutputService } from './services/owned-output.service.js';
import { OwnedPathGuardService } from './services/owned-path-guard.service.js';
import { OwnedPrefixCheckService } from './services/owned-prefix-check.service.js';
import { WholeOutputService } from './services/whole-output.service.js';

/**
 * Wires the services that write a target's owned paths (M20 D222, task 1542), and the one that guards an
 * output path a target owns whole.
 *
 * @param fileSystem - the file system they read and write through.
 * @returns the services. All are stateless.
 */
export function createOwnedOutputParts(fileSystem: IFileSystem): IOwnedOutputParts {
  const recordService = new OwnedFileRecordService(fileSystem);
  const guardService = new OwnedPathGuardService(fileSystem);
  const ownedOutputService = new OwnedOutputService(
    fileSystem,
    recordService,
    guardService,
    new OwnedPrefixCheckService(fileSystem, recordService),
  );
  return {
    ownedOutputService,
    ownedFileSyncService: new OwnedFileSyncService(
      fileSystem,
      ownedOutputService,
      recordService,
      guardService,
    ),
    wholeOutputService: new WholeOutputService(fileSystem, ownedOutputService),
  };
}
