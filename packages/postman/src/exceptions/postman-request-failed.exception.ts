import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a Postman API request gets no answer, an error status, or a body that is not the expected shape
 * (diagnostic `Postman/RequestFailed`).
 *
 * @remarks
 * Exit `1`. The message names the route and a fixed reason, never the key or a response body.
 */
export class PostmanRequestFailedException extends DomainException {
  readonly code = 'Postman/RequestFailed';

  readonly exitCode = 1;

  /**
   * @param route - the request, such as `GET /collections/123-abc`.
   * @param reason - why it failed, such as `status 500` or `the body is not JSON`.
   */
  constructor(
    readonly route: string,
    reason: string,
  ) {
    super(`The Postman request ${route} failed: ${reason}.`, []);
  }
}
