import type { IRouteCaller } from '../interfaces/i-route-caller.js';
import type { Route } from '../interfaces/i-route.js';

/**
 * Finds out who a request comes from, and refuses the ones the page must not answer: the place of sessions, API keys,
 * request limits and the check for forged requests (F50, design part 3 §15).
 *
 * @remarks
 * The handler asks it before every route, the open ones too, and no route can skip it. The handler itself then compares
 * the caller with the route's role and scope.
 */
export interface IRouteGuard {
  /**
   * Refuses everything but the routes of the limit `open`, which are the style, the icon and the health check, until the
   * page has an owner (F50, design part 2 §9.5). It comes before all else, so an address that does not exist gets the same
   * answer.
   *
   * @param route - the line of the table that would answer; `undefined` when there is none.
   * @returns nothing; rejects with `RequestRefusedException` to refuse.
   */
  assertHasOwner(route: Route | undefined): Promise<void>;

  /**
   * Refuses somebody who is not signed in, before the body of a form with files is read.
   *
   * @param request - the request, its body still on the way.
   * @returns nothing; rejects with `RequestRefusedException` to refuse. {@link identifyCaller} still checks everything.
   */
  assertSignedIn(request: Request): Promise<void>;

  /**
   * Checks one request.
   *
   * @param request - the request. Its body is whole and within the limit; read it from a `clone()`, because the route
   *   reads it again.
   * @param route - the line of the table that will answer.
   * @param clientAddress - the client's IP address, for the limits.
   * @returns who asks; rejects with `RequestRefusedException` to refuse.
   */
  identifyCaller(request: Request, route: Route, clientAddress: string): Promise<IRouteCaller>;
}
