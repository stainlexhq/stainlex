import type { IGuardedAnswer } from '../interfaces/i-guarded-answer.js';
import type { IGuardedRequest } from '../interfaces/i-guarded-request.js';

/**
 * Calls an address that a person typed, and never one inside the server's own network (F50, design of the hub §H4.2).
 *
 * @remarks
 * Every call to an address that is not in `status.yml` goes through this port. An adapter checks the address, every IP
 * address its name has, and each redirect the same way, and connects to an address it checked.
 */
export interface IGuardedFetch {
  /**
   * Reads an address with `GET`.
   *
   * @param request - what to read, and the limits.
   * @returns the last answer, whatever its status; rejects with `GuardedFetchFailedException`, which names the reason.
   */
  fetch(request: IGuardedRequest): Promise<IGuardedAnswer>;
}
