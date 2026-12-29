import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a command without the admin cannot read the page it is to change (F50, design part 1 §5.4).
 *
 * @remarks
 * Exit `1`. Nothing was written, and nobody will try again by itself.
 */
export class StatusPageUnreadableException extends DomainException {
  readonly code = 'statusPageUnreadable';

  readonly exitCode = 1;

  /**
   * @param storeAddress - the store.
   * @param action - what was tried, such as `read "publish.json"`.
   * @param reason - the store's own words.
   */
  constructor(storeAddress: string, action: string, reason: string) {
    super(
      `Nothing was written, because the page in ${storeAddress} could not be read. Check the address of the store, its key and your connection, then run the command again. Could not ${action}: ${reason}`,
    );
  }
}
