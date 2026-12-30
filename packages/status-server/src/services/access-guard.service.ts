import { noOwnerWords } from '../constants/refusal-words.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IAccessGuardParts } from '../interfaces/i-access-guard-parts.js';
import type { IRouteCaller } from '../interfaces/i-route-caller.js';
import type { Route } from '../interfaces/i-route.js';
import type { IRouteGuard } from '../ports/route-guard.port.js';

const nobody: IRouteCaller = { member: null, apiKey: null };

/**
 * Both ways to send an API key: `OAuth`, which is Statuspage's word for it and has nothing to do with OAuth 2.0 (raw 15
 * §10), and `Bearer`.
 */
const apiKeyPattern = /^(?:OAuth|Bearer) +(\S+)$/i;

/**
 * The guard of the admin (F50, design part 3 §15): finds out whose session or which API key a request has, refuses the
 * forged ones and counts the rest. It works from the route's line in the table alone, so a new route is guarded without a
 * word of its own.
 *
 * @remarks
 * The order matters. A forged request is refused before it is counted, or another site could use up a member's limit
 * through their own browser. Without a session nothing is counted for a screen: the refusal costs one read at most, less
 * than the count.
 */
export class AccessGuardService implements IRouteGuard {
  /** @param parts - what the guard works with. */
  constructor(private readonly parts: IAccessGuardParts) {}

  /** @inheritdoc */
  async assertHasOwner(route: Route | undefined): Promise<void> {
    if (route?.limit !== RouteLimit.open && !(await this.parts.members.hasOwner())) {
      throw new RequestRefusedException(401, new Map(), noOwnerWords);
    }
  }

  /** @inheritdoc */
  async isSignedIn(request: Request): Promise<boolean> {
    return (await this.parts.sessions.readSession(request)) !== null;
  }

  /** @inheritdoc */
  async identifyCaller(
    request: Request,
    route: Route,
    clientAddress: string,
  ): Promise<IRouteCaller> {
    if (route.role === 'apiKey') {
      return this.identifyKey(request, route);
    }
    if (route.method === 'GET') {
      this.parts.forgeryGuard.assertNotEmbeddedElsewhere(request);
    } else {
      this.parts.forgeryGuard.assertFromOwnPage(request);
    }
    if (route.role === 'none') {
      if (route.isUncounted !== true) {
        await this.parts.rateLimits.countAddress(route.limit, clientAddress);
      }
      return nobody;
    }
    return this.identifyMember(request, route);
  }

  /**
   * @returns the API key, if one came that works, once the call is counted. A session never opens the API: a browser would
   *   send its cookie for any site, and a call carries no form token.
   */
  private async identifyKey({ headers }: Request, route: Route): Promise<IRouteCaller> {
    const { keys, rateLimits } = this.parts;
    const secret = apiKeyPattern.exec(headers.get('Authorization') ?? '')?.[1];
    const apiKey = secret === undefined ? null : await keys.findWorkingKey(secret);
    if (apiKey === null) {
      return nobody;
    }
    await rateLimits.countCaller(route.limit, apiKey.id);
    await keys.noteUse(apiKey);
    return { member: null, apiKey };
  }

  /** @returns the person of the session, if there is one, once the form is found to be theirs and the request is counted. */
  private async identifyMember(request: Request, route: Route): Promise<IRouteCaller> {
    const session = await this.parts.sessions.readSession(request);
    if (session === null) {
      return nobody;
    }
    if (route.method !== 'GET') {
      await this.parts.forgeryGuard.assertFormToken(request, session.member.formToken);
    }
    await this.parts.rateLimits.countCaller(route.limit, session.tokenHash);
    return { member: session.member, apiKey: null };
  }
}
