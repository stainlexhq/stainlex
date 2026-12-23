import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a collection file is not JSON or does not match the Postman collection v2.1 schema (diagnostic
 * `Postman/CollectionFileInvalid`).
 *
 * @remarks
 * Exit `1`, a diagnostic: the file is at fault. The message names the JSON Pointer of the first error and never the
 * value found there, since a collection can carry a credential.
 */
export class PostmanCollectionFileInvalidException extends DomainException {
  readonly code = 'Postman/CollectionFileInvalid';

  readonly exitCode = 1;

  /**
   * @param pointer - the JSON Pointer to the first error; empty for the whole document.
   * @param reason - what is wrong, in the user's terms and without the offending value.
   */
  constructor(
    readonly pointer: string,
    reason: string,
  ) {
    super(
      `The Postman collection file is invalid${pointer === '' ? '' : ` at ${pointer}`}: ${reason}.`,
      [],
    );
  }
}
