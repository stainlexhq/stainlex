import type { OwnedFileSyncService } from '../services/owned-file-sync.service.js';
import type { OwnedOutputService } from '../services/owned-output.service.js';
import type { WholeOutputService } from '../services/whole-output.service.js';

/** The services that write a target's owned paths into the user's tree (M20 D222), or guard a whole output path. */
export interface IOwnedOutputParts {
  /** Checks the owned prefixes and stages the files. */
  ownedOutputService: OwnedOutputService;
  /** Commits the staged files. */
  ownedFileSyncService: OwnedFileSyncService;
  /** Checks an output path the target owns whole, and carries its lock files over. */
  wholeOutputService: WholeOutputService;
}
