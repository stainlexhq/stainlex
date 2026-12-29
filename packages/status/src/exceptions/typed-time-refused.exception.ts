import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a command was given a time or a length that cannot be read, or that has two readings: a command never asks
 * (F50, design part 2 §8.1).
 *
 * @remarks
 * Exit `2`, invalid usage. Nothing was written.
 */
export class TypedTimeRefusedException extends DomainException {
  readonly code = 'statusTimeRefused';

  readonly exitCode = 2;

  /** @param reason - what is wrong and what to write instead, as whole sentences. */
  constructor(reason: string) {
    super(`${reason} Nothing was written.`);
  }
}
