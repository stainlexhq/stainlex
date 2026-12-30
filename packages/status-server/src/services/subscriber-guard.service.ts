import { forgedRequestWords } from '../constants/refusal-words.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IRouteCaller } from '../interfaces/i-route-caller.js';
import type { IOpenRoute, Route } from '../interfaces/i-route.js';
import type { IRouteGuard } from '../ports/route-guard.port.js';
import type { RateLimitService } from './rate-limit.service.js';
import type { RequestForgeryGuardService } from './request-forgery-guard.service.js';

const nobody: IRouteCaller = { member: null, apiKey: null };

/**
 * The guard of the subscriber port (F50, design part 2 §10.1): it knows no person, no session and no key, so a route that needs
 * one answers nobody. It refuses the forms of other sites, and counts the rest by IP address.
 *
 * @remarks
 * A sign-up comes from the public page, which is on another host. A site that made its visitors send one would have a new IP
 * address for each, so only the page's own `Origin` passes. Every other form is on a page of this port. Leaving is the one thing
 * that may be asked for from anywhere.
 */
export class SubscriberGuardService implements IRouteGuard {
  /**
   * @param forgeryGuard - knows the port's own pages.
   * @param rateLimits - counts the requests.
   */
  constructor(
    private readonly forgeryGuard: RequestForgeryGuardService,
    private readonly rateLimits: Pick<RateLimitService, 'countAddress'>,
  ) {}

  /** Lets everything pass: nobody signs in here, so nothing waits for an owner. */
  assertHasOwner(): Promise<void> {
    return Promise.resolve();
  }

  /** @inheritdoc */
  isSignedIn(): Promise<boolean> {
    return Promise.resolve(false);
  }

  /** @inheritdoc */
  async identifyCaller(
    request: Request,
    route: Route,
    clientAddress: string,
  ): Promise<IRouteCaller> {
    this.assertNotForged(request, route);
    // A form that has a mail sent is counted by its route, once it is known to be a whole one.
    const isCountedByRoute = route.limit === RouteLimit.signUp;
    if (route.role === 'none' && route.isUncounted !== true && !isCountedByRoute) {
      await this.rateLimits.countAddress(route.limit, clientAddress);
    }
    return nobody;
  }

  /** Refuses what another site makes a browser send, before it is counted. */
  private assertNotForged(request: Request, route: Route): void {
    const { isFromAnywhere, readableFrom }: Pick<IOpenRoute, 'isFromAnywhere' | 'readableFrom'> =
      route.role === 'none' ? route : {};
    if (isFromAnywhere === true) return;
    if (route.method === 'GET') {
      this.forgeryGuard.assertNotEmbeddedElsewhere(request);
    } else if (readableFrom === undefined) {
      this.forgeryGuard.assertFromOwnPage(request);
    } else if (request.headers.get('Origin') !== readableFrom) {
      throw new RequestRefusedException(403, new Map(), forgedRequestWords);
    }
  }
}
