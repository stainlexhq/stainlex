import type { AcceptedDriftKind } from '../enums/accepted-drift-kind.enum.js';

/**
 * One difference of the public surface that `adopt` accepts. It is kept in the adoption record, so a
 * resumed push still lists it in the pull request.
 */
export interface IAcceptedSurfaceChange {
  /** Why it is accepted. */
  kind: AcceptedDriftKind;
  /** The symbol's path. */
  path: string;
  /** What changed, in the words of every surface diagnostic, without a full stop. */
  description: string;
}
