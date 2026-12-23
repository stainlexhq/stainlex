import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IPostmanCreatedCollection } from './i-postman-created-collection.js';

/**
 * What `stainlex postman push` did, or would do under `--dry-run` (F49 design 2 §5.1, §6): the change report and the
 * collection it went to.
 */
export interface IPostmanPushOutcome {
  /** The collection pushed to, or the one created; `null` for a create under `--dry-run`. */
  collectionUid: string | null;
  /** The names of the generated requests the remote did not have; every request of the file when creating. */
  added: string[];
  /** The names of the matched requests whose generated fields differ. */
  changed: string[];
  /** The names of the remote requests removed under `--prune`. */
  removed: string[];
  /** The names of the remote requests no generated one matches, kept without `--prune`. */
  kept: string[];
  /** How many matched requests are the same on both sides. */
  unchangedCount: number;
  /** Whether the remote collection differs from what was pushed; `false` sent no `PUT` ("already up to date"). */
  isChanged: boolean;
  /**
   * Whether the push changes the collection's settings or folders (the merge's `isCollectionChanged`); `false` when
   * creating. The pretty report says so; the JSON document has no such key (names page §3).
   */
  isCollectionChanged: boolean;
  /** The collection `--create` made; `null` when an existing one was updated, and under `--dry-run`. */
  created: IPostmanCreatedCollection | null;
  /** The workspace `--create` created in, or would under `--dry-run`; `null` when an existing collection was found. */
  workspaceId: string | null;
  /** One `Postman/RequestKept` Warning per name in {@link kept}; none when creating. */
  diagnostics: IDiagnostic[];
}
