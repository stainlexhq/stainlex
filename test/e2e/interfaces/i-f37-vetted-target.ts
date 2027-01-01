import type { IIntegratedTreeCheck } from '@stainlex/repo';

/** The target an F37 clone holds, and the type check its merged picks pass. */
export interface IF37VettedTarget {
  /** The target, as `stainlex.yml` names it. */
  readonly target: string;
  /** The type check every merged pick passes. */
  readonly treeCheck: IIntegratedTreeCheck;
}
