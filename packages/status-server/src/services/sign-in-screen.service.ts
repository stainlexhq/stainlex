import { logLine } from '@stainlex/status';

import { emailLinkRules } from '../constants/email-link-rules.constant.js';
import { noOwnerWords } from '../constants/refusal-words.constant.js';
import { signInRefusalWords } from '../constants/sign-in-refusal-words.constant.js';
import { returnPathRules } from '../constants/return-path-rules.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import { SignInMethodInvalidException } from '../exceptions/sign-in-method-invalid.exception.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';
import type { IDoorOptions } from '../interfaces/i-door-options.js';
import type { IRouteContext } from '../interfaces/i-route-context.js';
import type { IOpenRoute, Route } from '../interfaces/i-route.js';
import type { ISignInProvider } from '../interfaces/i-sign-in-provider.js';
import type { ISignInScreenParts } from '../interfaces/i-sign-in-screen-parts.js';
import { renderIcon } from './admin-icon.function.js';
import { findProviderByIssuer, nameIssuer } from './find-provider.function.js';
import { readPage } from './read-page.function.js';
import {
  buildReturnCookie,
  buildSignedInAnswer,
  readReturnPath,
  resolveReturnPath,
} from './return-path.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const open: Pick<IOpenRoute, 'role' | 'limit' | 'scope'> = {
  role: 'none',
  limit: RouteLimit.signIn,
  scope: RouteScope.none,
};

/**
 * @returns the wanted page that a button sent with it, or that the browser remembers where the button had none, as after
 *   the wrong provider; `null` for Home.
 */
async function readSentReturnPath(request: Request): Promise<string | null> {
  try {
    const path = (await request.formData()).get(returnPathRules.fieldName);
    if (typeof path === 'string') return resolveReturnPath(path);
  } catch {
    // A form without fields has no body.
  }
  return readReturnPath(request);
}

/** @returns the wanted page of the screen's own address, or the one the browser remembers; `null` for Home. */
function findReturnPath(request: Request): string | null {
  const sentPath = new URL(request.url).searchParams.get(returnPathRules.fieldName);
  return resolveReturnPath(sentPath) ?? readReturnPath(request);
}

/** The sign-in screen, and the way to a provider and back (F50, design part 2 §9.2, appendix §D, look guide §4). */
export class SignInScreenService {
  /** @param parts - the providers, and what the screen works with. */
  constructor(private readonly parts: ISignInScreenParts) {}

  /** The providers that are on, in the order of their buttons. */
  get providers(): readonly ISignInProvider[] {
    return this.parts.providers;
  }

  /** Whether a link by email signs people in here. */
  get hasEmailLink(): boolean {
    return this.parts.emailLink !== null;
  }

  /** @returns the screen, what its buttons post to, and the return address of each provider. */
  buildRoutes(): readonly Route[] {
    const path = '/sign-in/<method>';
    return [
      {
        ...open,
        method: 'GET',
        path: '/sign-in',
        handle: (request: Request) => this.showProviders(request),
      },
      // Somebody who reloads the page between here and the provider.
      { ...open, method: 'GET', path, handle: () => this.redirect('/sign-in') },
      {
        ...open,
        method: 'POST',
        path,
        handle: (request: Request, { parameters }: IRouteContext) =>
          this.answerSignIn(parameters.get('method'), async (provider) =>
            this.leave(request, provider, null, await readSentReturnPath(request)),
          ),
      },
      {
        ...open,
        method: 'GET',
        path: `${path}/return`,
        handle: (request: Request, { parameters }: IRouteContext) =>
          // A HEAD is no browser that came back, and an attempt works only once.
          request.method === 'HEAD'
            ? new Response()
            : this.answerSignIn(parameters.get('method'), (provider) =>
                this.comeBack(provider, request),
              ),
      },
      ...(this.parts.emailLink?.buildRoutes() ?? []),
    ];
  }

  /**
   * Starts to add one more way to sign in, for somebody who is signed in.
   *
   * @param request - the request of the form.
   * @param name - the `name` of the provider's method, as the form sent it.
   * @param memberId - the person, as their session says.
   * @returns the page that leads on to the provider, or says why not.
   * @throws {RequestRefusedException} 404 when no provider with this name is on.
   */
  startAdding(request: Request, name: string, memberId: string): Promise<Response> {
    return this.answerSignIn(name, (provider) => this.leave(request, provider, memberId, null));
  }

  /**
   * The buttons of the providers, the form for a link by email, and the way in without them.
   *
   * @remarks
   * The wanted page goes with the buttons, and into a cookie for the links: one is opened from a mail or a terminal, and
   * knows nothing of this screen but what the browser remembers.
   */
  private async showProviders(request: Request): Promise<Response> {
    const { providers, emailLink } = this.parts;
    const isHostLinkOnlyWay = providers.length === 0 && emailLink === null;
    const returnPath = findReturnPath(request);
    const buttons = providers.map(
      (provider) =>
        safeHtml`<button class="button button-secondary" formaction="/sign-in/${provider.method.name}">${this.renderButtonText(provider)}</button>
`,
    );
    const form =
      providers.length === 0
        ? ''
        : safeHtml`<form method="post">${this.parts.shell.renderReturnField(returnPath)}${buttons}</form>`;
    const answer = await this.drawDoor(
      200,
      'Sign in',
      safeHtml`<p class="lead">For the team that writes the status page.</p>
${form}
${emailLink?.renderForm() ?? ''}
<details${isHostLinkOnlyWay ? ' open' : ''}><summary>${renderIcon('chevron')}None of these works</summary><p>${noOwnerWords.text}</p><pre tabindex="0">${noOwnerWords.command ?? ''}</pre></details>`,
    );
    if (returnPath !== null) {
      answer.headers.set('Set-Cookie', buildReturnCookie(returnPath));
    }
    return answer;
  }

  /**
   * Sends the browser to the provider, by a page of ours that leads on.
   *
   * @remarks
   * A redirect would not work: with our `form-action 'self'`, Chrome and Safari block the redirect of a form too.
   */
  private async leave(
    request: Request,
    provider: ISignInProvider,
    memberId: string | null,
    returnPath: string | null,
  ): Promise<Response> {
    const { address, cookie } = await this.parts.signIns.start(
      request,
      provider,
      memberId,
      returnPath,
    );
    const answer = await this.drawDoor(
      200,
      memberId === null ? 'Sign in' : 'Add a way to sign in',
      safeHtml`<div class="door-next"><a class="button" href="${address}">${this.renderButtonText(provider)}</a></div>`,
      { nextAddress: address },
    );
    answer.headers.set('Set-Cookie', cookie);
    return answer;
  }

  /** Lets the person in whom the provider sent back. */
  private async comeBack(provider: ISignInProvider, request: Request): Promise<Response> {
    const { path, cookie } = await this.parts.signIns.finish(provider, request);
    return cookie === null
      ? this.redirect(path ?? '/')
      : buildSignedInAnswer(request, path, cookie);
  }

  /** Does one step of a sign-in at the provider with this name, and draws the page of a refusal. */
  private async answerSignIn(
    name: string | undefined,
    takeStep: (provider: ISignInProvider) => Promise<Response>,
  ): Promise<Response> {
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
    const known = knownIssuers
      .map((issuer) => findProviderByIssuer(this.parts.providers, issuer))
      .find((found) => found !== undefined);
    if (known !== undefined) {
      return this.drawDoor(status, title, this.renderKnownElsewhere(provider, known));
    }
    const [knownIssuer] = knownIssuers;
    if (knownIssuer !== undefined) {
      return this.drawDoor(status, title, this.renderKnownWithoutButton(provider, knownIssuer));
    }
    // Only somebody who is signed in, and wanted to add a way, ever reads this one.
    const isAdding = refusal === SignInRefusal.usedByAnotherMember;
    return this.drawDoor(
      status,
      title,
      isAdding ? this.renderNo(text, '/me', 'Back to your account') : this.renderNo(text),
    );
  }

  private renderNo(text: string, path = '/sign-in', buttonLabel = 'Back to sign in'): SafeHtml {
    return safeHtml`<p class="lead">${text}</p>
<form action="${path}"><button class="button">${buttonLabel}</button></form>`;
  }

  /** Tells a person exactly with which provider they have their account, and leads there. */
  private renderKnownElsewhere(used: ISignInProvider, known: ISignInProvider): SafeHtml {
    return safeHtml`<p class="lead">You came in with ${used.label}. The email of that account is already used here, with ${known.label}.</p>
<p class="lead">Sign in with ${known.label} first. Then add ${used.label} under "Ways to sign in".</p>
<form method="post" action="/sign-in/${known.method.name}"><button class="button">${this.renderButtonText(known)}</button><a class="button button-quiet" href="/sign-in">Other ways</a></form>`;
  }

  /** The same for a way that has no button here: the link by email, or one that `status.yml` has switched off since. */
  private renderKnownWithoutButton(used: ISignInProvider, issuer: string): SafeHtml {
    const isEmailLink = issuer === emailLinkRules.method;
    const way = isEmailLink ? 'a link by email' : nameIssuer(this.parts.providers, issuer);
    const start = safeHtml`You came in with ${used.label}. The email of that account is already used here, with ${way}`;
    if (isEmailLink && this.hasEmailLink) {
      return safeHtml`<p class="lead">${start}.</p>
${this.renderNo(`Get a link by email first. Then add ${used.label} under "Ways to sign in".`)}`;
    }
    return safeHtml`<p class="lead">${start}, and that is switched off here now.</p>
<p class="lead">${noOwnerWords.text}</p><pre tabindex="0">${noOwnerWords.command ?? ''}</pre>
<p class="lead">Then add ${used.label} under "Ways to sign in".</p>`;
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

  private redirect(path: string): Response {
    return new Response(null, { status: 303, headers: { Location: path } });
  }
}
