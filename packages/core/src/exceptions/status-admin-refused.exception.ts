import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the admin answers and does not do what was asked (F50, design appendix §C).
 *
 * @remarks
 * Exit `1`. Nothing was changed.
 */
export class StatusAdminRefusedException extends DomainException {
  readonly code = 'statusAdminRefused';

  readonly exitCode = 1;

  /**
   * @param status - the HTTP status.
   * @param reason - the admin's own words, and what helps.
   */
  constructor(
    readonly status: number,
    reason: string,
  ) {
    super(`The admin did not do it. ${reason}`);
  }
}
