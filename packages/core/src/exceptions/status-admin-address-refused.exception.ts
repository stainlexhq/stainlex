import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the address of the admin cannot be called (F50, design appendix §C).
 *
 * @remarks
 * Exit `2`. Nothing was changed. It does not repeat an address that may hold a password.
 */
export class StatusAdminAddressRefusedException extends DomainException {
  readonly code = 'statusAdminAddressRefused';

  readonly exitCode = 2;

  /** @param reason - what is wrong with it, as a whole sentence. */
  constructor(reason: string) {
    super(`The address of the admin cannot be used. ${reason}`);
  }
}
