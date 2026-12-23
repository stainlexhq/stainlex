import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IPostmanCollection } from './i-postman-collection.js';

/** What merging the generated collection into the remote one built (design 2, §6, PC-12). */
export interface IPostmanMergeOutcome {
  /** The collection to `PUT`: the generated requests and folders, with the remote IDs and the team's edits. */
  body: IPostmanCollection;
  /** The names of the generated requests the remote did not hold. */
  added: string[];
  /** The names of the matched requests whose generated fields differ from the remote's. */
  changed: string[];
  /** The names of the remote requests no generated one matches, removed because of `--prune`. */
  removed: string[];
  /** The names of the remote requests no generated one matches, kept because `--prune` was not given. */
  kept: string[];
  /** The count of matched requests whose generated fields equal the remote's. */
  unchangedCount: number;
  /** Whether `body` differs from the remote collection; when `false`, push sends nothing ("already up to date"). */
  isChanged: boolean;
  /**
   * Whether the body changes what stainlex owns outside the requests (a folder renamed or moved, the collection auth,
   * a generated variable), so a push whose requests are all unchanged still says why it sends a `PUT`.
   */
  isCollectionChanged: boolean;
  /** One `Postman/RequestKept` Warning per name in `kept`. */
  diagnostics: IDiagnostic[];
}
