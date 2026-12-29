import type { IPageMoveOutcome, IStoreChanges } from '@stainlex/status';

/** What came of `status publish --without-admin` (F50, design appendix §C). */
export interface IStatusEmergencyPublishOutcome extends IPageMoveOutcome {
  /** What would change in the store, for a dry run; `null` when it did change. */
  plannedChanges: IStoreChanges | null;
}
