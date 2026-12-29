import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when an argument or an option of a `status` command cannot be used (F50, design appendix §C).
 *
 * @remarks
 * Exit `2`, invalid usage. Nothing was written.
 */
export class StatusCommandRefusedException extends DomainException {
  readonly code = 'statusCommandRefused';

  readonly exitCode = 2;

  /** @param reason - what is wrong and what to do, as whole sentences. */
  constructor(reason: string) {
    super(`${reason} Nothing was written.`);
  }
}
