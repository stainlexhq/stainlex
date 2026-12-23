import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the Postman converter refuses an OpenAPI document (`result: false`, F49 design 2 §5.1).
 *
 * @remarks
 * Exit `1`: the document, not stainlex, is at fault. A converter that throws is an internal fault and is not wrapped.
 */
export class PostmanConversionFailedException extends DomainException {
  readonly code = 'Postman/ConversionFailed';

  readonly exitCode = 1;

  /**
   * @param reason - the converter's own reason.
   */
  constructor(reason: string) {
    super(`The Postman converter could not convert the OpenAPI document: ${reason}`);
  }
}
