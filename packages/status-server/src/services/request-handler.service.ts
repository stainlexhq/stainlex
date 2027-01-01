import { DomainException } from '@stainlex/diagnostics';
import { logLine } from '@stainlex/status';

import { signedOutUploadWords } from '../constants/refusal-words.constant.js';
import { requestLimits } from '../constants/request-limits.constant.js';
import { ownHostCallHeaders, securityHeaders } from '../constants/security-headers.constant.js';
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
import { toApiError } from './api-refusal.function.js';
import { resolveClientAddress } from './client-address.function.js';
import { describeError } from './describe-failure.function.js';
import type { RefusalPageService } from './refusal-page.service.js';
import { readRequestBody } from './request-body.function.js';
import { resolveReturnPath } from './return-path.function.js';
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
   * @param refusals - draws the pages that say no.
   * @param options - what the host sets.
   */
  constructor(
    private readonly table: RouteTableService,
    private readonly guard: IRouteGuard,
    private readonly refusals: Pick<RefusalPageService, 'render' | 'renderPlain'>,
    private readonly options: IRequestHandlerOptions,
  ) {}

  /** Every route of the listener, so that a test can walk them all. */
  get routes(): readonly Route[] {
    return this.table.routes;
  }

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
    const ownHeaders =
      response.ok && route !== undefined && 'isCallingOwnHost' in route
        ? ownHostCallHeaders
        : this.listFrameHeaders(response, route);
    for (const [name, value] of [...securityHeaders, ...ownHeaders]) {
      headers.set(name, value);
    }
    const readableFrom = route?.role === 'none' ? route.readableFrom : undefined;
    return this.allowReading(headers, readableFrom);
  }

  /** @returns the headers, with the leave for the pages of another origin to read the answer, when there is one. */
  private allowReading(headers: Headers, origin: string | undefined): Headers {
    if (origin !== undefined) {
      headers.set('Access-Control-Allow-Origin', origin);
    }
    return headers;
  }

  /** @returns the security headers that a page in a frame of ours has in place of the usual ones. */
  private listFrameHeaders(
    { ok }: Response,
    route: Route | undefined,
  ): ReadonlyMap<string, string> {
    const isFramed = ok && route !== undefined && 'frameHeaders' in route;
    return (isFramed ? route.frameHeaders : undefined) ?? new Map();
  }

  /** @returns what the route answers, or what the refusal or the failure looks like. */
  private async answer(
    request: Request,
    match: IRouteMatch | null,
    route: Route | undefined,
    connectionAddress: string,
  ): Promise<Response> {
    const { limits = requestLimits } = this.options;
    const toTimeout = (): AnswerTimedOutException => new AnswerTimedOutException();
    let received = request;
    try {
      await withinTime(this.guard.assertHasOwner(route), limits.answerTimeoutMs, toTimeout);
      if (match === null) {
        throw new RequestRefusedException(404);
      }
      if (route === undefined) {
        throw new RequestRefusedException(405, new Map([['Allow', this.listMethods(match)]]));
      }
      received = await this.readBody(request, route, limits);
      return await withinTime(
        // A copy: the page of a refusal may have to keep the form that the route has read already.
        this.answerRoute(
          route,
          received.clone(),
          this.buildContext(request, connectionAddress, match),
        ),
        limits.answerTimeoutMs,
        toTimeout,
      );
    } catch (error) {
      return this.toErrorResponse(error, route, received);
    }
  }

  /**
   * @returns the request with its body whole. A form with files may send more, but only from somebody who is signed in. The
   *   texts of anybody else still come through, for the page that keeps them over a sign-in.
   */
  private async readBody(request: Request, route: Route, limits: IRequestLimits): Promise<Request> {
    const uploadLimits = 'uploadLimits' in route ? route.uploadLimits : undefined;
    if (uploadLimits === undefined) {
      return readRequestBody(request, limits);
    }
    const isSignedIn = await withinTime(
      this.guard.isSignedIn(request),
      limits.answerTimeoutMs,
      () => new AnswerTimedOutException(),
    );
    const strangerLimits = { ...limits, tooLargeWords: signedOutUploadWords };
    return readRequestBody(request, isSignedIn ? uploadLimits : strangerLimits);
  }

  private buildContext(
    { headers }: Request,
    connectionAddress: string,
    { parameters }: IRouteMatch,
  ): IRouteContext {
    const forwardedFor = headers.get('X-Forwarded-For');
    const { trustedProxies } = this.options;
    return {
      clientAddress: resolveClientAddress(connectionAddress, forwardedFor, trustedProxies),
      parameters,
    };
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
    request: Request,
  ): Promise<Response> {
    const refusal =
      error instanceof RequestRefusedException ? error : new RequestRefusedException(500);
    if (refusal !== error) {
      const routeName = route === undefined ? 'A request' : `${route.method} ${route.path}`;
      this.options.reportFailure(logLine`${routeName} failed: ${this.describeFailure(error)}`);
    }
    const headers = new Headers([...refusal.headers]);
    const isApi = new URL(request.url).pathname.startsWith(apiPathPrefix);
    headers.set('Content-Type', isApi ? 'application/json' : 'text/html; charset=utf-8');
    const body = isApi
      ? JSON.stringify(toApiError(refusal))
      : await this.renderRefusal(refusal, request);
    return new Response(body, { status: refusal.status, headers });
  }

  /** @returns the page that says no; a plain one when what it needs from the database does not come. */
  private async renderRefusal(refusal: RequestRefusedException, request: Request): Promise<string> {
    const { answerTimeoutMs } = this.options.limits ?? requestLimits;
    try {
      return await withinTime(
        this.refusals.render(refusal, request, this.resolveWantedPath(request)),
        answerTimeoutMs,
        () => new AnswerTimedOutException(),
      );
    } catch {
      // What failed here has failed for the route already, and was reported then, or it will be at the next request.
      return this.refusals.renderPlain(refusal.words);
    }
  }

  /** @returns the page to come back to after a sign-in: this one, or the screen whose form was sent. */
  private resolveWantedPath({ method, url }: Request): string | null {
    const { pathname, search } = new URL(url);
    const hasScreen = this.table
      .findRoutes(pathname)
      ?.routes.some((candidate) => candidate.method === 'GET');
    return hasScreen === true
      ? resolveReturnPath(method === 'POST' ? pathname : `${pathname}${search}`)
      : null;
  }

  /** @returns the code of an error, or its name and place, and never its text, which can hold a secret. */
  private describeFailure(error: unknown): string {
    return error instanceof DomainException ? error.code : describeError(error);
  }
}
