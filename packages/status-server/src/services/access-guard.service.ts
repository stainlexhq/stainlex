import type { IRouteCaller } from '../interfaces/i-route-caller.js';
import type { Route } from '../interfaces/i-route.js';
import type { IRouteGuard } from '../ports/route-guard.port.js';
import type { RateLimitService } from './rate-limit.service.js';
import type { RequestForgeryGuardService } from './request-forgery-guard.service.js';
import type { SessionService } from './session.service.js';

const nobody: IRouteCaller = { member: null, apiKey: null };

/**
 * The guard of the admin (F50, design part 3 §15): finds out whose session a request has, refuses the forged ones and
 * counts the rest. It works from the route's line in the table alone, so a new route is guarded without a word of its own.
 *
 * @remarks
 * The order matters. A forged request is refused before it is counted, or another site could use up a member's limit
 * through their own browser. Without a session nothing is counted for a screen: the refusal costs one read at most, less
 * than the count.
 */
export class AccessGuardService implements IRouteGuard {
  /**
   * @param sessions - reads the session.
   * @param forgeryGuard - refuses what does not come from our own pages.
   * @param rateLimits - counts the requests.
   */
  constructor(
    private readonly sessions: SessionService,
    private readonly forgeryGuard: RequestForgeryGuardService,
    private readonly rateLimits: RateLimitService,
  ) {}

  /** @inheritdoc */
  async identifyCaller(
    request: Request,
    route: Route,
    clientAddress: string,
  ): Promise<IRouteCaller> {
    if (route.role === 'apiKey') {
      // No key can be made before task 1759, so nobody has one. A session never opens the API: a browser would send its
      // cookie for any site, and a call carries no form token.
      return nobody;
    }
    if (route.method === 'GET') {
      this.forgeryGuard.assertNotEmbeddedElsewhere(request);
    } else {
      this.forgeryGuard.assertFromOwnPage(request);
    }
    if (route.role === 'none') {
      await this.rateLimits.countAddress(route.limit, clientAddress);
      return nobody;
    }
    return this.identifyMember(request, route);
  }

  /** @returns the person of the session, if there is one, once the form is found to be theirs and the request is counted. */
  private async identifyMember(request: Request, route: Route): Promise<IRouteCaller> {
    const session = await this.sessions.readSession(request);
    if (session === null) {
      return nobody;
    }
    if (route.method !== 'GET') {
      await this.forgeryGuard.assertFormToken(request, session.member.formToken);
    }
    await this.rateLimits.countCaller(route.limit, session.tokenHash);
    return { member: session.member, apiKey: null };
  }
}
