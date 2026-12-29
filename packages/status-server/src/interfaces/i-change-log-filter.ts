import type { ChangeTargetKind } from '@stainlex/status';

/** One choice of what the change log shows (F50, design appendix §D, screen 9). */
export interface IChangeLogFilter {
  /** The word in the address; empty for everything. */
  about: string;
  /** What the list to choose from says. */
  label: string;
  /** What the changes may be about. */
  targetKinds: readonly ChangeTargetKind[];
}
