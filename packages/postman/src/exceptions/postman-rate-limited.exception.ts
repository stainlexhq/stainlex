import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when Postman keeps answering 429, asks for a wait longer than a push waits, or has spent the monthly quota
 * (diagnostic `Postman/RateLimited`).
 *
 * @remarks
 * Exit `1`. The message names the route and the wait or the quota, never the key or a response body.
 */
export class PostmanRateLimitedException extends DomainException {
  readonly code = 'Postman/RateLimited';

  readonly exitCode = 1;

  /**
   * @param route - the request, such as `PUT /collections/123-abc`.
   * @param reason - what to wait for, such as `retry after 120 s` or `the monthly API quota is spent`.
   */
  constructor(
    readonly route: string,
    reason: string,
  ) {
    super(`Postman rate-limited ${route}: ${reason}.`, []);
  }
}
