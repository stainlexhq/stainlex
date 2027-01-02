import type { AcceptedDriftKind } from '../enums/accepted-drift-kind.enum.js';

/**
 * The accepted differences of one kind, as the adoption report and its pull request list them.
 */
export interface IAcceptedDriftGroup {
  /** The kind. */
  kind: AcceptedDriftKind;
  /** Whether the kind can break code in a rare way (D279). */
  canBreakCode: boolean;
  /** What the kind means for code that uses the SDK, in plain words, without a full stop. */
  meaning: string;
  /** What changed, one entry per difference, in ordinal path order; never empty. */
  items: readonly string[];
}
