import type { StatusAdminUnreachableException } from '@stainlex/core';
import { DomainException } from '@stainlex/diagnostics';

import type { IShellLines } from '../interfaces/i-shell-lines.js';

/**
 * Raised when the admin does not answer a command (F50, design appendix 2 §H): what to run in its place comes with it.
 *
 * @remarks
 * Exit `1`.
 */
export class StatusAdminSilentException extends DomainException {
  readonly code = 'Status/AdminUnreachable';

  readonly exitCode = 1;

  /**
   * @param failure - what came in place of an answer.
   * @param advice - what to do, which ends with the lines to paste, if there are any.
   * @param commandLines - the same command without the admin; `null` when it has no such form.
   */
  constructor(
    failure: StatusAdminUnreachableException,
    advice: string,
    readonly commandLines: IShellLines | null,
  ) {
    super(`${failure.message} ${advice}`);
  }
}
