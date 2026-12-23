import type { IPostmanCreatedCollectionReport } from './i-postman-created-collection-report.js';

/**
 * The `--format json` document of `stainlex postman push` (F49, design 2 §6, names page §3).
 */
export interface IPostmanPushJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The names of the generated requests the remote collection did not have. */
  added: string[];
  /** The names of the matched requests whose generated fields differ. */
  changed: string[];
  /** The names of the remote requests removed under `--prune`. */
  removed: string[];
  /** The names of the remote requests no generated one matches, kept without `--prune`. */
  kept: string[];
  /** How many matched requests are the same on both sides. */
  unchangedCount: number;
  /** The collection `--create` made, else `null`. */
  created: IPostmanCreatedCollectionReport | null;
}
