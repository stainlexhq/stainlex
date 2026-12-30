import type { IApiKeyCaller } from './i-api-key-caller.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** What the handler of any route gets beside the request. */
export interface IRouteContext {
  /** The IP address of the client, as far as the trusted proxies vouch for it; see `resolveClientAddress`. */
  clientAddress: string;
  /** The values of the `<name>` parts of the route's path, decoded. They are the caller's text: never trust them. */
  parameters: ReadonlyMap<string, string>;
}

/** What the handler of a screen gets: always a person whose role is enough for the route. */
export interface IMemberRouteContext extends IRouteContext {
  /** Who asks. */
  member: ISignedInMember;
}

/** What the handler of an API call gets: always a key whose scope is enough for the route. */
export interface IApiRouteContext extends IRouteContext {
  /** The key the call came with. */
  apiKey: IApiKeyCaller;
}
