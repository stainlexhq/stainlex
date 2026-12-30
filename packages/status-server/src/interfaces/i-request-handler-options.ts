import type { LogLine } from '@stainlex/status';

import type { IRequestLimits } from './i-request-limits.js';

/** What the handler of a listener needs to know of the host (F50, design part 3 §15). */
export interface IRequestHandlerOptions {
  /** `trustedProxies` of `status.yml`: how many proxies in front may say who the client is. */
  trustedProxies: number;
  /**
   * Told, in one line, of a request that failed inside. The line names the route and the kind of error, and never an
   * address, a value or an error's text, because each of them can hold a secret.
   */
  reportFailure: (line: LogLine) => void;
  /** Other limits than `requestLimits`, for a test. */
  limits?: IRequestLimits;
}
