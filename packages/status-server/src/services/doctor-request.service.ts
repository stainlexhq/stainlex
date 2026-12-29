import type { IHttpRequester, IMonitorHttpExchange } from '@stainlex/monitor';
import { toSafeText } from '@stainlex/status';

import { doctorLimits } from '../constants/doctor-limits.constant.js';

/** Some stores send the cross-origin header only to a request from another origin. */
const otherOrigin = 'https://example.com';

/** Opens an address for `status doctor` as a browser does: without a key, and from another site (F50, design part 3 §11). */
export class DoctorRequestService {
  /** @param httpRequester - makes the call. */
  constructor(private readonly httpRequester: IHttpRequester) {}

  /**
   * Opens one address.
   *
   * @param url - the address. It must hold no secret.
   * @returns the answer; it never rejects.
   */
  open(url: string): Promise<IMonitorHttpExchange> {
    return this.httpRequester.send(
      {
        method: 'GET',
        url,
        headers: { origin: otherOrigin },
        body: null,
        timeoutMs: doctorLimits.requestTimeoutMs,
        allowedHosts: [],
      },
      new AbortController().signal,
    );
  }

  /**
   * Says why an answer is not the wanted one.
   *
   * @param exchange - the answer.
   * @returns the reason that there is none, without an address in it, or the status.
   */
  describe({ failure, status }: IMonitorHttpExchange): string {
    return failure === null ? `HTTP ${String(status)}` : toSafeText(failure.reason);
  }

  /**
   * Whether an answer may be read by a page of another site.
   *
   * @param exchange - the answer.
   * @returns whether it names every origin, or the one that asked.
   */
  isOpenToOtherSites({ headers }: IMonitorHttpExchange): boolean {
    return ['*', otherOrigin].includes(headers['access-control-allow-origin'] ?? '');
  }
}
