import { DomainException } from '@stainlex/diagnostics';

import { sourceProblemWords } from '../constants/source-problem-words.constant.js';
import type { SourceProblem } from '../enums/source-problem.enum.js';

/**
 * Raised when Statuspage cannot be read (F50, design part 3 §13). What was read before stays.
 *
 * @remarks
 * It carries what was asked for, never the key nor what came back.
 */
export class SourceUnreadableException extends DomainException {
  readonly code = 'statuspageUnreadable';

  readonly exitCode = 1;

  /**
   * @param problem - the reason.
   * @param path - what was asked for, below the address of the API.
   * @param status - the HTTP status; `0` for no answer.
   */
  constructor(
    readonly problem: SourceProblem,
    path: string,
    status: number,
  ) {
    const answer = status === 0 ? 'no answer' : `HTTP ${String(status)}`;
    super(`${sourceProblemWords[problem]} (${answer} for ${path})`);
  }
}
