import { DomainException } from '@stainlex/diagnostics';

import { statuspageProblemWords } from '../constants/statuspage-problem-words.constant.js';
import type { StatuspageProblem } from '../enums/statuspage-problem.enum.js';

/**
 * Raised when Statuspage cannot be read (F50, design part 3 §13). What was read before stays.
 *
 * @remarks
 * It carries what was asked for, never the key nor what came back.
 */
export class StatuspageUnreadableException extends DomainException {
  readonly code = 'statuspageUnreadable';

  readonly exitCode = 1;

  /**
   * @param problem - the reason.
   * @param path - what was asked for, below the address of the API.
   * @param status - the HTTP status; `0` for no answer.
   */
  constructor(
    readonly problem: StatuspageProblem,
    path: string,
    status: number,
  ) {
    const answer = status === 0 ? 'no answer' : `HTTP ${String(status)}`;
    super(`${statuspageProblemWords[problem]} (${answer} for ${path})`);
  }
}
