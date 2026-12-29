import { logLine } from '@stainlex/status';

import { noOwnerWords } from '../constants/refusal-words.constant.js';
import { signInRefusalWords } from '../constants/sign-in-refusal-words.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import { SignInMethodInvalidException } from '../exceptions/sign-in-method-invalid.exception.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';
import type { IDoorOptions } from '../interfaces/i-door-options.js';
import type { IRouteContext } from '../interfaces/i-route-context.js';
import type { IOpenRoute, Route } from '../interfaces/i-route.js';
import type { ISignInProvider } from '../interfaces/i-sign-in-provider.js';
import type { ISignInScreenParts } from '../interfaces/i-sign-in-screen-parts.js';
import { renderIcon } from './admin-icon.function.js';
import { readPage } from './read-page.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const open: Pick<IOpenRoute, 'role' | 'limit' | 'scope'> = {
  role: 'none',
  limit: RouteLimit.signIn,
  scope: RouteScope.none,
};

/** @returns an issuer address to compare with another. */
function withoutLastSlash(issuer: string): string {
  return issuer.replace(/\/$/, '');
}

/** The sign-in screen, and the way to a provider and back (F50, design part 2 §9.2, appendix §D, look guide §4). */
export class SignInScreenService {
  /** @param parts - the providers, and what the screen works with. */
  constructor(private readonly parts: ISignInScreenParts) {}

  /** @returns the screen, what its buttons post to, and the return address of each provider. */
  buildRoutes(): readonly Route[] {
    const path = '/sign-in/<method>';
    return [
      { ...open, method: 'GET', path: '/sign-in', handle: () => this.showProviders() },
      // Somebody who reloads the page between here and the provider.
      { ...open, method: 'GET', path, handle: () => this.redirect('/sign-in', null) },
      {
        ...open,
        method: 'POST',
        path,
        handle: (_request: Request, context: IRouteContext) =>
          this.answerSignIn(context, (provider) => this.leave(provider)),
      },
      {
        ...open,
        method: 'GET',
        path: `${path}/return`,
        handle: (request: Request, context: IRouteContext) =>
          // A HEAD is no browser that came back, and an attempt works only once.
          request.method === 'HEAD'
            ? new Response()
            : this.answerSignIn(context, (provider) => this.comeBack(provider, request)),
      },
      ...(this.parts.emailLink?.buildRoutes() ?? []),
    ];
  }

  /** The buttons of the providers, the form for a link by email, and the way in without them. */
  private async showProviders(): Promise<Response> {
    const { providers, emailLink } = this.parts;
    const isHostLinkOnlyWay = providers.length === 0 && emailLink === null;
    const buttons = providers.map(
      (provider) =>
        safeHtml`<button class="button button-secondary" formaction="/sign-in/${provider.method.name}">${this.renderButtonText(provider)}</button>
`,
    );
    const form = providers.length === 0 ? '' : safeHtml`<form method="post">${buttons}</form>`;
    return this.drawDoor(
      200,
      'Sign in',
      safeHtml`<p class="lead">For the team that writes the status page.</p>
${form}
${emailLink?.renderForm() ?? ''}
<details${isHostLinkOnlyWay ? ' open' : ''}><summary>${renderIcon('chevron')}None of these works</summary><p>${noOwnerWords.text}</p><pre tabindex="0">${noOwnerWords.command ?? ''}</pre></details>`,
    );
  }

  /**
   * Sends the browser to the provider, by a page of ours that leads on.
   *
   * @remarks
   * A redirect would not work: with our `form-action 'self'`, Chrome and Safari block the redirect of a form too.
   */
  private async leave(provider: ISignInProvider): Promise<Response> {
    const { address, cookie } = await this.parts.signIns.start(provider, null);
    const answer = await this.drawDoor(
      200,
      'Sign in',
      safeHtml`<div class="door-next"><a class="button" href="${address}">${this.renderButtonText(provider)}</a></div>`,
      { nextAddress: address },
    );
    answer.headers.set('Set-Cookie', cookie);
    return answer;
  }

  /** Lets the person in whom the provider sent back. */
  private async comeBack(provider: ISignInProvider, request: Request): Promise<Response> {
    const { path, cookie } = await this.parts.signIns.finish(provider, request);
    return this.redirect(path, cookie);
  }

  /** Does one step of a sign-in at the provider of the address, and draws the page of a refusal. */
  private async answerSignIn(
    { parameters }: IRouteContext,
    takeStep: (provider: ISignInProvider) => Promise<Response>,
  ): Promise<Response> {
    const name = parameters.get('method');
    const provider = this.parts.providers.find(({ method }) => method.name === name);
    if (provider === undefined) {
      throw new RequestRefusedException(404);
    }
    try {
      return await takeStep(provider);
    } catch (error) {
      if (error instanceof SignInMethodInvalidException) {
        this.parts.reportFailure(
          logLine`Sign-in with ${provider.method.name} failed: ${error.code}`,
        );
        // Its message says which setting is wrong and repeats no value, so whoever set it up can read it here.
        return this.drawDoor(500, 'That did not work', this.renderNo(error.message));
      }
      if (!(error instanceof SignInRefusedException)) throw error;
      const { refusal, detail } = error;
      if (detail !== null) {
        this.parts.reportFailure(
          logLine`Sign-in with ${provider.method.name} failed: ${refusal}, ${detail}`,
        );
      }
      return this.drawRefusal(error, provider);
    }
  }

  private async drawRefusal(
    { refusal, knownIssuers }: SignInRefusedException,
    provider: ISignInProvider,
  ): Promise<Response> {
    const { status, title, text } = signInRefusalWords[refusal];
    // `status.yml` may have a slash at the end where the provider has none, or the other way round.
    const known = this.parts.providers.find(({ method }) =>
      knownIssuers.map(withoutLastSlash).includes(withoutLastSlash(method.issuer)),
    );
    if (known !== undefined) {
      return this.drawDoor(status, title, this.renderKnownElsewhere(provider, known));
    }
    return this.drawDoor(status, title, this.renderNo(text));
  }

  private renderNo(text: string): SafeHtml {
    return safeHtml`<p class="lead">${text}</p>
<form action="/sign-in"><button class="button">Back to sign in</button></form>`;
  }

  /** Tells a person exactly with which provider they have their account, and leads there. */
  private renderKnownElsewhere(used: ISignInProvider, known: ISignInProvider): SafeHtml {
    return safeHtml`<p class="lead">You came in with ${used.label}. The email of that account is already used here, with ${known.label}.</p>
<p class="lead">Sign in with ${known.label} first. Then add ${used.label} under "Ways to sign in".</p>
<form method="post" action="/sign-in/${known.method.name}"><button class="button">${this.renderButtonText(known)}</button><a class="button button-quiet" href="/sign-in">Other ways</a></form>`;
  }

  private renderButtonText({ logo, label }: ISignInProvider): SafeHtml {
    return safeHtml`${logo ?? ''}Continue with ${label}`;
  }

  private async drawDoor(
    status: number,
    title: string,
    content: SafeHtml,
    options: IDoorOptions = {},
  ): Promise<Response> {
    const page = await readPage(this.parts.reader);
    const door = this.parts.shell.renderDoor(title, content, { ...options, pageName: page?.name });
    return new Response(door.toString(), {
      status,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  private redirect(path: string, cookie: string | null): Response {
    const headers = new Headers({ Location: path });
    if (cookie !== null) headers.set('Set-Cookie', cookie);
    return new Response(null, { status: 303, headers });
  }
}
