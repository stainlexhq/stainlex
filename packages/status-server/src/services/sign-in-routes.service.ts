import { signInLinkRules } from '../constants/sign-in-link-rules.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IRouteContext } from '../interfaces/i-route-context.js';
import type { IOpenRoute, Route } from '../interfaces/i-route.js';
import type { AdminShellService } from './admin-shell.service.js';
import { buildSignedInAnswer, readReturnPath } from './return-path.function.js';
import { safeHtml } from './safe-html.function.js';
import type { SessionService } from './session.service.js';
import type { SignInLinkService } from './sign-in-link.service.js';

/** The way in by a link, and the way out (F50, design part 2 §9.5 and appendix §D). */
export class SignInRoutesService {
  /**
   * @param links - knows the links.
   * @param sessions - starts and ends the sessions.
   * @param shell - draws the page of a link.
   */
  constructor(
    private readonly links: SignInLinkService,
    private readonly sessions: SessionService,
    private readonly shell: AdminShellService,
  ) {}

  /** @returns the page of a link, what its button posts to, and the end of a session. */
  buildRoutes(): readonly Route[] {
    const link: Omit<IOpenRoute, 'method' | 'handle'> = {
      path: `${signInLinkRules.pathPrefix}<token>`,
      role: 'none',
      limit: RouteLimit.signIn,
      scope: RouteScope.none,
    };
    return [
      {
        ...link,
        method: 'GET',
        handle: (_request: Request, context: IRouteContext) => this.showButton(context),
      },
      {
        ...link,
        method: 'POST',
        handle: (request: Request, context: IRouteContext) => this.signIn(request, context),
      },
      {
        method: 'POST',
        path: '/sign-out',
        role: MemberRole.reader,
        limit: RouteLimit.write,
        scope: RouteScope.session,
        isRecentSignInNeeded: false,
        handle: async (request) =>
          // The browser goes on with a GET.
          new Response(null, {
            status: 303,
            headers: {
              Location: '/sign-in',
              'Set-Cookie': await this.sessions.endSession(request),
            },
          }),
      },
    ];
  }

  /** Shows a button, and whom it signs in, so that nobody takes a stranger's link for their own. */
  private async showButton({ parameters }: IRouteContext): Promise<Response> {
    const { name } = await this.links.requireHolder(parameters.get('token') ?? '');
    const page = this.shell.renderDoor(
      'Sign in',
      safeHtml`<p class="lead">This link signs you in as ${name}. It works once.</p>
<form method="post"><button class="button">Sign in</button></form>`,
    );
    return new Response(page.toString(), {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  /** Uses the link up, and starts the session. */
  private async signIn(request: Request, { parameters }: IRouteContext): Promise<Response> {
    const { id } = await this.links.useLink(parameters.get('token') ?? '');
    const cookie = await this.sessions.startSession(request, id, signInLinkRules.method);
    return buildSignedInAnswer(request, readReturnPath(request), cookie);
  }
}
