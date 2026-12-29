import type { IApiKeyCaller } from './i-api-key-caller.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/**
 * Who a request comes from, as the route guard found out.
 *
 * @remarks
 * The handler compares it with the route's role and scope, so a guard that finds nobody opens nothing.
 */
export interface IRouteCaller {
  /** The person of the session; `null` when there is none. */
  member: ISignedInMember | null;
  /** The API key; `null` when there is none. */
  apiKey: IApiKeyCaller | null;
}
