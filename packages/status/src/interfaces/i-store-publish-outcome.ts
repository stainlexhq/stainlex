import type { IPublishOutcome } from './i-publish-outcome.js';
import type { IStoreChanges } from './i-store-changes.js';

/** What came of publishing by a command on the host (F50, design appendix §C). */
export interface IStorePublishOutcome extends IPublishOutcome {
  /** How many old pages and images were copied from where the page was. */
  copiedCount: number;
  /** The old pages and images the new store lacks, in the order of their keys. */
  missingKeys: string[];
  /** What would change in the store, for a dry run; `null` when it did change. */
  plannedChanges: IStoreChanges | null;
}
