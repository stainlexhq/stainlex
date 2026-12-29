import type { IStatusReader } from '@stainlex/status';

import { emailLinkRules } from '../constants/email-link-rules.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IRouteContext } from '../interfaces/i-route-context.js';
import type { IOpenRoute, Route } from '../interfaces/i-route.js';
import type { AdminShellService } from './admin-shell.service.js';
import type { EmailLinkService } from './email-link.service.js';
import { readPage } from './read-page.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** Where the form posts to. */
const formPath = `/sign-in/${emailLinkRules.method}`;

/** The part of the sign-in screen that asks for a link by email (F50, design part 2 §9.4, look guide §4). */
export class EmailLinkScreenService {
  /**
   * @param links - takes the wish for a link.
   * @param shell - draws the page that says to look in the mailbox.
   * @param reader - reads the name of the page.
   * @param hasProviders - whether the screen has buttons of providers too, so that the words can speak of them.
   */
  constructor(
    private readonly links: EmailLinkService,
    private readonly shell: AdminShellService,
    private readonly reader: IStatusReader,
    private readonly hasProviders: boolean,
  ) {}

  /** @returns what the form posts to, and the way back for somebody who opens that address. */
  buildRoutes(): readonly Route[] {
    const form: Omit<IOpenRoute, 'method' | 'handle'> = {
      path: formPath,
      role: 'none',
      limit: RouteLimit.signIn,
      scope: RouteScope.none,
    };
    return [
      {
        ...form,
        method: 'GET',
        handle: () => new Response(null, { status: 303, headers: { Location: '/sign-in' } }),
      },
      {
        ...form,
        method: 'POST',
        handle: (request: Request, context: IRouteContext) => this.askForLink(request, context),
      },
    ];
  }

  /** @returns the form with the field for the address, for the sign-in screen, under the buttons of the providers. */
  renderForm(): SafeHtml {
    const label = this.hasProviders ? 'Or get a link by email' : 'Get a link by email';
    return safeHtml`<form method="post" action="${formPath}"><label class="label" for="sign-in-email">${label}</label><input class="input" id="sign-in-email" name="${emailLinkRules.addressField}" type="email" autocomplete="email" required><button class="button">Send me a link</button></form>`;
  }

  /** Answers the same whatever was typed, also when it is no address at all. */
  private async askForLink(request: Request, { clientAddress }: IRouteContext): Promise<Response> {
    const typedAddress = await this.readTypedAddress(request);
    const cookie = await this.links.askForLink(request, typedAddress, clientAddress);
    const page = await readPage(this.reader);
    const otherWay = this.hasProviders
      ? safeHtml`<li>If you usually sign in with one of the buttons, use that button.</li>`
      : '';
    const door = this.shell.renderDoor(
      'Check your mail',
      safeHtml`<p class="lead">If this address can sign in by email, a link is on its way.</p>
<ul class="door-notes"><li>It works once, for 15 minutes.</li><li>Open it in this browser. It does not work in another one.</li>${otherWay}</ul>
<a class="button button-secondary" href="/sign-in">Back to sign in</a>`,
      { pageName: page?.name },
    );
    return new Response(door.toString(), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': cookie },
    });
  }

  /** @returns the text of the field; empty when the body is no form or has no such text. */
  private async readTypedAddress(request: Request): Promise<string> {
    try {
      const value = (await request.formData()).get(emailLinkRules.addressField);
      return typeof value === 'string' ? value : '';
    } catch {
      return '';
    }
  }
}
