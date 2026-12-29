import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the public store fails a publishing pass (F50, design part 1 §5.1, appendix 2 §H).
 *
 * @remarks
 * Exit `1`. Readers keep the last good page, and the next pass puts right whatever this one left. It has no `cause`: the
 * error of a store can carry the signed request.
 */
export class PublishFailedException extends DomainException {
  readonly code = 'Status/PublishFailed';

  readonly exitCode = 1;

  /**
   * @param action - what was tried, such as `write "index.html"`.
   * @param reason - the store's own words.
   */
  constructor(
    readonly action: string,
    readonly reason: string,
  ) {
    super(
      `The status page could not be published: could not ${action}. Readers keep the last good page, and the next pass tries again. If it goes on, check the store of publishTo and its key. The store said: ${reason}`,
    );
  }
}
