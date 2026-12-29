import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `status.yml` does not give a command on the host what it needs (F50, design appendix §B).
 *
 * @remarks
 * Exit `2`, invalid usage: the file is missing, or the one setting the command reads is.
 */
export class StatusFileUnusableException extends DomainException {
  readonly code = 'statusFileUnusable';

  readonly exitCode = 2;

  /**
   * @param path - the file.
   * @param reason - what is wrong and what to do, as whole sentences.
   */
  constructor(path: string, reason: string) {
    super(`${path} cannot be used. ${reason}`, [path]);
  }
}
