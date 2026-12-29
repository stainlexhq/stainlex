import { signInLinkRules } from '../constants/sign-in-link-rules.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IRouteContext } from '../interfaces/i-route-context.js';
import type { IOpenRoute, Route } from '../interfaces/i-route.js';
import type { ISignInRoutesParts } from '../interfaces/i-sign-in-routes-parts.js';
import { readPage } from './read-page.function.js';
import { safeHtml } from './safe-html.function.js';

/** The way in by a link of the host or of a mail, and the way out (F50, design part 2 §9.4, §9.5 and appendix §D). */
export class SignInRoutesService {
  /** @param parts - what the pages work with. */
  constructor(private readonly parts: ISignInRoutesParts) {}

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
        handle: (request: Request, context: IRouteContext) => this.showButton(request, context),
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
          this.redirect('/sign-in', await this.parts.sessions.endSession(request)),
      },
    ];
  }

  /** Shows a button, and whom it signs in, so that nobody takes a stranger's link for their own. */
  private async showButton(request: Request, { parameters }: IRouteContext): Promise<Response> {
    const token = parameters.get('token') ?? '';
    const { name } =
      (await this.parts.emailLinks?.findHolder(request, token)) ??
      (await this.parts.links.requireHolder(token));
    const page = await readPage(this.parts.reader);
    const door = this.parts.shell.renderDoor(
      'Sign in',
      safeHtml`<p class="lead">This link signs you in as ${name}. It works once.</p>
<form method="post"><button class="button">Sign in</button></form>`,
      { pageName: page?.name },
    );
    return new Response(door.toString(), {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  /** Uses the link up, and starts the session. */
  private async signIn(request: Request, { parameters }: IRouteContext): Promise<Response> {
    const token = parameters.get('token') ?? '';
    const emailLinkCookie = await this.parts.emailLinks?.signIn(request, token);
    if (typeof emailLinkCookie === 'string') {
      return this.redirect('/', emailLinkCookie);
    }
    const { id } = await this.parts.links.useLink(token);
    const cookie = await this.parts.sessions.startSession(request, id, signInLinkRules.method);
    return this.redirect('/', cookie);
  }

  /** @returns the answer to a form that changes the cookie: the browser goes on with a GET. */
  private redirect(path: string, cookie: string): Response {
    return new Response(null, { status: 303, headers: { Location: path, 'Set-Cookie': cookie } });
  }
}
