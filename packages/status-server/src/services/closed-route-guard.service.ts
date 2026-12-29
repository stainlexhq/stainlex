import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IRouteCaller } from '../interfaces/i-route-caller.js';
import type { Route } from '../interfaces/i-route.js';
import type { IRouteGuard } from '../ports/route-guard.port.js';

/**
 * The guard while there are no sessions: it knows nobody, so every route that needs a role or a key is refused, and so is
 * every request that could change something. Task 1746 puts the real one in its place.
 */
export class ClosedRouteGuardService implements IRouteGuard {
  /** @inheritdoc */
  identifyCaller(_request: Request, route: Route): Promise<IRouteCaller> {
    return route.role === 'none' && route.method === 'GET'
      ? Promise.resolve({ member: null, apiKey: null })
      : Promise.reject(new RequestRefusedException(403));
  }
}
