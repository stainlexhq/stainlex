import type { OwnedFileSyncService } from '../services/owned-file-sync.service.js';
import type { OwnedOutputService } from '../services/owned-output.service.js';

/** The services that write a target's owned paths into the user's tree (M20 D222). */
export interface IOwnedOutputParts {
  /** Checks the owned prefixes and stages the files. */
  ownedOutputService: OwnedOutputService;
  /** Commits the staged files. */
  ownedFileSyncService: OwnedFileSyncService;
}
