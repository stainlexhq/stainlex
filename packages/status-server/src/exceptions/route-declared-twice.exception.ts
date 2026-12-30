import { DomainException } from '@stainlex/diagnostics';

/** Raised when two lines of the route table answer the same requests, so that one of them would never run. */
export class RouteDeclaredTwiceException extends DomainException {
  readonly code = 'routeDeclaredTwice';

  readonly exitCode = 1;

  /**
   * @param method - the HTTP method of both.
   * @param path - the path of the second.
   */
  constructor(method: string, path: string) {
    super(`Two routes answer ${method} ${path}.`);
  }
}
