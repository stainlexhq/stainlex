import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when an object store refuses a call or cannot be reached (F50, design part 1 §5.1). A write whose condition did
 * not hold is an answer, not a failure.
 *
 * @remarks
 * It has no `cause`: the error of a store's SDK can carry the access key id and the signed request, which `--debug` would
 * print.
 */
export class PublishStoreFailedException extends DomainException {
  readonly code = 'publishStoreFailed';

  readonly exitCode = 1;

  /**
   * @param action - what was tried, such as `write "live.json"`.
   * @param address - the store's address.
   * @param reason - why it failed; never a key's value.
   */
  constructor(action: string, address: string, reason: string) {
    super(`Could not ${action} in the store ${address}: ${reason}.`);
  }
}
