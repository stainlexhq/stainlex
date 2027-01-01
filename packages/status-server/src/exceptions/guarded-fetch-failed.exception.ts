import { DomainException } from '@stainlex/diagnostics';

import { guardedFetchProblemWords } from '../constants/guarded-fetch-words.constant.js';
import type { GuardedFetchProblem } from '../enums/guarded-fetch-problem.enum.js';

/**
 * Raised when an address that a person typed may not be called, or gave no answer (F50, design of the hub §H4.2).
 *
 * @remarks
 * It carries neither the address nor what came back.
 */
export class GuardedFetchFailedException extends DomainException {
  readonly code = 'guardedFetchFailed';

  readonly exitCode = 1;

  /** @param problem - the reason. */
  constructor(readonly problem: GuardedFetchProblem) {
    super(guardedFetchProblemWords[problem]);
  }
}
