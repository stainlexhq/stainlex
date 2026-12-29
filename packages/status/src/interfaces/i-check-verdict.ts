import type { CheckProblem } from '../enums/check-problem.enum.js';
import type { ILocationVerdict } from './i-location-verdict.js';

/** What all locations together say about a check, by the monitor's own quorum (F50, design part 2 §6.3). */
export interface ICheckVerdict extends ILocationVerdict {
  /** The check. */
  checkName: string;
  /** Whether enough locations have something to say. When not, everything else here means nothing. */
  isKnown: boolean;
  /** Why the check says nothing; `null` when it does, or when too few locations agree. */
  problem: CheckProblem | null;
}
