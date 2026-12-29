import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a store's address is empty, names no bucket, or has a scheme that is not known (F50, appendix §B), so a
 * mistyped store never turns into a folder of that name.
 *
 * @remarks
 * The address is not quoted, because people paste keys into it.
 */
export class StoreAddressInvalidException extends DomainException {
  readonly code = 'invalidStoreAddress';

  readonly exitCode = 2;

  constructor() {
    super(
      'The address of a store is s3://<bucket>/<prefix>, gs://<bucket>/<prefix> or the path of a folder; the prefix may be left out. Keys are never part of it.',
    );
  }
}
