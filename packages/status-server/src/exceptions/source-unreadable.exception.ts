import { DomainException } from '@stainlex/diagnostics';

import { importSourceNames } from '../constants/import-source-names.constant.js';
import { sourceProblemWords } from '../constants/source-problem-words.constant.js';
import type { ImportSource } from '../enums/import-source.enum.js';
import type { SourceProblem } from '../enums/source-problem.enum.js';

/**
 * Raised when the service that a page is imported from cannot be read (F50, design part 3 §13). What was read before stays.
 *
 * @remarks
 * It carries what was asked for, never the key nor what came back.
 */
export class SourceUnreadableException extends DomainException {
  readonly code: string;

  readonly exitCode = 1;

  /** The reason and what to do next, for people: the message without what was asked for. */
  readonly explanation: string;

  /**
   * @param source - the service.
   * @param problem - the reason.
   * @param path - what was asked for, below the address of the API.
   * @param status - the HTTP status; `0` for no answer.
   */
  constructor(
    source: ImportSource,
    readonly problem: SourceProblem,
    path: string,
    readonly status: number,
  ) {
    const answer = status === 0 ? 'no answer' : `HTTP ${String(status)}`;
    const explanation = sourceProblemWords[problem](importSourceNames[source]);
    super(`${explanation} (${answer} for ${path})`);
    this.code = `${source}Unreadable`;
    this.explanation = explanation;
  }
}
