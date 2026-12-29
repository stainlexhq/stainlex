import { returnPathRules } from '../constants/return-path-rules.constant.js';
import { signInLinkRules } from '../constants/sign-in-link-rules.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IRouteContext } from '../interfaces/i-route-context.js';
import type { IOpenRoute, Route } from '../interfaces/i-route.js';
import type { ISignInRoutesParts } from '../interfaces/i-sign-in-routes-parts.js';
import { readPage } from './read-page.function.js';
import { buildSignedInAnswer, readReturnPath } from './return-path.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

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
        method: 'GET',
        path: returnPathRules.signedInPath,
        role: MemberRole.reader,
        limit: RouteLimit.read,
        scope: RouteScope.session,
        handle: () => this.showSignedIn(),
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
              'Set-Cookie': await this.parts.sessions.endSession(request),
            },
          }),
      },
    ];
  }

  /** Tells somebody who signed in in a new tab that their form waits in the other one. */
  private async showSignedIn(): Promise<Response> {
    return this.drawDoor(
      'You are signed in',
      safeHtml`<p class="lead">Go back to the tab with your change, and go on there. You can close this one.</p>
<div class="door-next"><a class="button button-secondary" href="/">Go to Home instead</a></div>`,
    );
  }

  /** Shows a button, and whom it signs in, so that nobody takes a stranger's link for their own. */
  private async showButton(request: Request, { parameters }: IRouteContext): Promise<Response> {
    const token = parameters.get('token') ?? '';
    const { name } =
      (await this.parts.emailLinks?.findHolder(request, token)) ??
      (await this.parts.links.requireHolder(token));
    return this.drawDoor(
      'Sign in',
      safeHtml`<p class="lead">This link signs you in as ${name}. It works once.</p>
<form method="post"><button class="button">Sign in</button></form>`,
    );
  }

  private async drawDoor(title: string, content: SafeHtml): Promise<Response> {
    const page = await readPage(this.parts.reader);
    const door = this.parts.shell.renderDoor(title, content, { pageName: page?.name });
    return new Response(door.toString(), {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  /** Uses the link up, and starts the session. */
  private async signIn(request: Request, { parameters }: IRouteContext): Promise<Response> {
    const token = parameters.get('token') ?? '';
    const cookie =
      (await this.parts.emailLinks?.signIn(request, token)) ??
      (await this.signInByHostLink(request, token));
    return buildSignedInAnswer(request, readReturnPath(request), cookie);
  }

  /** @returns the session's cookie for the person of a link that the host made. */
  private async signInByHostLink(request: Request, token: string): Promise<string> {
    const { id } = await this.parts.links.useLink(token);
    return this.parts.sessions.startSession(request, id, signInLinkRules.method);
  }
}
