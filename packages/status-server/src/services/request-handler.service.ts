import { DomainException } from '@stainlex/diagnostics';
import { logLine } from '@stainlex/status';

import { requestLimits } from '../constants/request-limits.constant.js';
import { securityHeaders } from '../constants/security-headers.constant.js';
import { AnswerTimedOutException } from '../exceptions/answer-timed-out.exception.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IApiKeyCaller } from '../interfaces/i-api-key-caller.js';
import type { IRequestHandlerOptions } from '../interfaces/i-request-handler-options.js';
import type { IRequestLimits } from '../interfaces/i-request-limits.js';
import type { IRouteContext } from '../interfaces/i-route-context.js';
import type { IRouteMatch } from '../interfaces/i-route-match.js';
import type { IApiRoute, IScreenPostRoute, IScreenRoute, Route } from '../interfaces/i-route.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { IRouteGuard } from '../ports/route-guard.port.js';
import type { AdminShellService } from './admin-shell.service.js';
import { resolveClientAddress } from './client-address.function.js';
import { readRequestBody } from './request-body.function.js';
import { assertRecentSignIn, isKeyScopeEnough, isRoleEnough } from './route-permission.function.js';
import type { RouteTableService } from './route-table.service.js';
import { withinTime } from './within-time.function.js';

/** Where the API's addresses begin. Its refusals are JSON, as Statuspage's are. */
const apiPathPrefix = '/v1/';

/**
 * Answers every request of one listener (F50, design part 1 §3 and part 3 §15): a function from a web `Request` to a
 * `Response`, so it runs on Node and on Workers.
 *
 * @remarks
 * Every request takes the same way, and no route can leave a step out: whether there is an owner, the route table, the body within its limits, the
 * guard, the comparison of the caller with what the route needs (role, scope, recent sign-in), the route, and the security
 * headers on whatever comes out. It never rejects.
 */
export class RequestHandlerService {
  /**
   * @param table - the routes of the listener.
   * @param guard - finds out who asks.
   * @param shell - draws the page that says no.
   * @param options - what the host sets.
   */
  constructor(
    private readonly table: RouteTableService,
    private readonly guard: IRouteGuard,
    private readonly shell: AdminShellService,
    private readonly options: IRequestHandlerOptions,
  ) {}

  /**
   * Answers one request.
   *
   * @param request - the request.
   * @param connectionAddress - the IP address the connection comes from, as the platform tells it.
   * @returns the answer.
   */
  async handle(request: Request, connectionAddress: string): Promise<Response> {
    const { pathname } = new URL(request.url);
    const match = this.table.findRoutes(pathname);
    // A GET route also answers HEAD, which monitors and link checkers send.
    const method = request.method === 'HEAD' ? 'GET' : request.method;
    const route = match?.routes.find((candidate) => candidate.method === method);
    const response = await this.answer(request, match, route, connectionAddress);
    const headers = this.buildHeaders(response, route);
    const body = request.method === 'HEAD' ? null : response.body;
    return new Response(body, { status: response.status, headers });
  }

  /** @returns the headers of an answer, with those for security over what the route says. */
  private buildHeaders(response: Response, route: Route | undefined): Headers {
    const headers = new Headers(response.headers);
    if (!headers.has('Cache-Control')) {
      headers.set('Cache-Control', 'no-store');
    }
    const isFramed = response.ok && route !== undefined && 'frameHeaders' in route;
    const frameHeaders = isFramed ? (route.frameHeaders ?? []) : [];
    for (const [name, value] of [...securityHeaders, ...frameHeaders]) {
      headers.set(name, value);
    }
    return headers;
  }

  /** @returns what the route answers, or what the refusal or the failure looks like. */
  private async answer(
    request: Request,
    match: IRouteMatch | null,
    route: Route | undefined,
    connectionAddress: string,
  ): Promise<Response> {
    const { limits = requestLimits, trustedProxies } = this.options;
    const toTimeout = (): AnswerTimedOutException => new AnswerTimedOutException();
    try {
      await withinTime(this.guard.assertHasOwner(route), limits.answerTimeoutMs, toTimeout);
      if (match === null) {
        throw new RequestRefusedException(404);
      }
      if (route === undefined) {
        throw new RequestRefusedException(405, new Map([['Allow', this.listMethods(match)]]));
      }
      const forwardedFor = request.headers.get('X-Forwarded-For');
      const context: IRouteContext = {
        clientAddress: resolveClientAddress(connectionAddress, forwardedFor, trustedProxies),
        parameters: match.parameters,
      };
      return await withinTime(
        this.answerRoute(route, await this.readBody(request, route, limits), context),
        limits.answerTimeoutMs,
        toTimeout,
      );
    } catch (error) {
      return this.toErrorResponse(error, route, new URL(request.url).pathname);
    }
  }

  /** @returns the request with its body whole. A form with files may send more, but only from somebody who is signed in. */
  private async readBody(request: Request, route: Route, limits: IRequestLimits): Promise<Request> {
    const uploadLimits = 'uploadLimits' in route ? route.uploadLimits : undefined;
    if (uploadLimits !== undefined) {
      await withinTime(
        this.guard.assertSignedIn(request),
        limits.answerTimeoutMs,
        () => new AnswerTimedOutException(),
      );
    }
    return readRequestBody(request, uploadLimits ?? limits);
  }

  /** Asks the guard who it is, compares that with the table, and only then runs the route. */
  private async answerRoute(
    route: Route,
    request: Request,
    context: IRouteContext,
  ): Promise<Response> {
    const { member, apiKey } = await this.guard.identifyCaller(
      request,
      route,
      context.clientAddress,
    );
    if (route.role === 'none') {
      return route.handle(request, context);
    }
    return route.role === 'apiKey'
      ? route.handle(request, { ...context, apiKey: this.requireApiKey(apiKey, route) })
      : route.handle(request, { ...context, member: this.requireMember(member, route) });
  }

  /** @returns the key, when there is one and its scope is enough for the route. */
  private requireApiKey(apiKey: IApiKeyCaller | null, route: IApiRoute): IApiKeyCaller {
    if (apiKey === null) {
      throw new RequestRefusedException(401);
    }
    if (!isKeyScopeEnough(apiKey.scope, route.scope)) {
      throw new RequestRefusedException(403);
    }
    return apiKey;
  }

  /** @returns the person, when there is one, their role is enough for the route and so is the age of their sign-in. */
  private requireMember(
    member: ISignedInMember | null,
    route: IScreenRoute | IScreenPostRoute,
  ): ISignedInMember {
    if (member === null) {
      throw new RequestRefusedException(401);
    }
    if (!isRoleEnough(member.role, route.role)) {
      throw new RequestRefusedException(403);
    }
    if (route.method === 'POST' && route.isRecentSignInNeeded) {
      assertRecentSignIn(member);
    }
    return member;
  }

  /** @returns the methods of a path, for the header `Allow`. */
  private listMethods({ routes }: IRouteMatch): string {
    const methods = routes.map(({ method }) => method);
    return [...methods, ...(methods.includes('GET') ? ['HEAD'] : [])].join(', ');
  }

  /** Turns a refusal into its page or its JSON. Anything else is our fault: it is reported, and the caller learns nothing. */
  private async toErrorResponse(
    error: unknown,
    route: Route | undefined,
    pathname: string,
  ): Promise<Response> {
    const refusal =
      error instanceof RequestRefusedException ? error : new RequestRefusedException(500);
    if (refusal !== error) {
      const routeName = route === undefined ? 'A request' : `${route.method} ${route.path}`;
      this.options.reportFailure(logLine`${routeName} failed: ${this.describeFailure(error)}`);
    }
    const { words } = refusal;
    const headers = new Headers([...refusal.headers]);
    const isApi = pathname.startsWith(apiPathPrefix);
    headers.set('Content-Type', isApi ? 'application/json' : 'text/html; charset=utf-8');
    const body = isApi
      ? JSON.stringify({ error: [words.text, words.command ?? []].flat().join(' ') })
      : (await this.shell.renderRefusal(words)).toString();
    return new Response(body, { status: refusal.status, headers });
  }

  /** @returns the code or the name of an error, and never its text, which can hold a secret. */
  private describeFailure(error: unknown): string {
    if (error instanceof DomainException) {
      return error.code;
    }
    return error instanceof Error ? error.name : typeof error;
  }
}
