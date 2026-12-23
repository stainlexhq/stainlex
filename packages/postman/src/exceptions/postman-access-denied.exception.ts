import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when Postman answers 401 or 403 (diagnostic `Postman/AccessDenied`).
 *
 * @remarks
 * Exit `1`: the user can act on it. The message names the route and the status, never the key.
 */
export class PostmanAccessDeniedException extends DomainException {
  readonly code = 'Postman/AccessDenied';

  readonly exitCode = 1;

  /**
   * @param route - the request, such as `GET /collections/123-abc`.
   * @param status - the HTTP status, 401 or 403.
   */
  constructor(
    readonly route: string,
    readonly status: number,
  ) {
    super(
      `Postman refused ${route} with status ${String(status)}: the API key is wrong or revoked, or lacks Editor access to the collection.`,
      [],
    );
  }
}
