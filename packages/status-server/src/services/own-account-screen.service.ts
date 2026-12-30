import { ChangeIdReusedException } from '@stainlex/status';

import { emailLinkRules } from '../constants/email-link-rules.constant.js';
import { peopleWords } from '../constants/people-words.constant.js';
import { roleLabels } from '../constants/role-labels.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IListedMember } from '../interfaces/i-listed-member.js';
import type { IOwnAccountScreenParts } from '../interfaces/i-own-account-screen-parts.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { IScreenBody } from '../interfaces/i-screen-body.js';
import type { ISignInProvider } from '../interfaces/i-sign-in-provider.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { ITypedForm } from '../interfaces/i-typed-form.js';
import { renderIcon } from './admin-icon.function.js';
import { renderMessage } from './admin-message.function.js';
import { findProviderByIssuer, nameIssuer } from './find-provider.function.js';
import { renderNameForm } from './member-name-form.function.js';
import { readNameForm } from './people-form.function.js';
import { assertRecentSignIn } from './route-permission.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readText } from './sent-form.function.js';
import { renderSignInAgain } from './sign-in-again.function.js';
import { emptyForm } from './typed-form.function.js';

const { own: words } = peopleWords;

/**
 * The screen of one's own account (F50, design part 2 §9.3 and appendix §D, screen 7): who one is here, and the ways to
 * sign in, to which one adds more oneself.
 *
 * @remarks
 * Adding needs a sign-in of the last hour: with a session that somebody left open, a stranger could otherwise add a way in
 * of their own, and keep it after the session is over. A new name needs no more than the session.
 */
export class OwnAccountScreenService {
  /** @param parts - what the screen works with. */
  constructor(private readonly parts: IOwnAccountScreenParts) {}

  /** @returns the lines for the route table. */
  buildRoutes(): readonly Route[] {
    const screen = { path: '/me', role: MemberRole.viewer, scope: RouteScope.session } as const;
    return [
      {
        ...screen,
        method: 'GET',
        limit: RouteLimit.read,
        handle: (request, context) => this.show(request, context),
      },
      {
        ...screen,
        method: 'POST',
        limit: RouteLimit.write,
        // Only a new way to sign in needs one, and asks for it itself.
        isRecentSignInNeeded: false,
        handle: (request, context) => this.change(request, context),
      },
    ];
  }

  private async change(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const form = await request.formData();
    if (readText(form, 'action') === 'rename') {
      return this.rename(form, member);
    }
    assertRecentSignIn(member);
    return this.parts.signInScreen.startAdding(request, readText(form, 'method'), member.id);
  }

  /** Changes what the person is called; or shows the form again with what does not fit. */
  private async rename(form: FormData, member: ISignedInMember): Promise<Response> {
    const { pages, changeForms, memberChanges } = this.parts;
    const { typed, value } = readNameForm(form);
    if (value === null) {
      return this.draw(member, { status: 422 }, typed);
    }
    const page = await pages.requirePage();
    const request = changeForms.readRequest(form, page, member);
    try {
      await memberChanges.rename(request, member.id, { name: value, oldName: member.name });
    } catch (error) {
      if (!(error instanceof ChangeIdReusedException)) throw error;
      const message = renderMessage({ tone: 'ask', ...peopleWords.formUsed });
      return this.draw(member, { message, status: 409 });
    }
    return pages.toRedirect('/me', { done: 'renamed' });
  }

  private show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const done = new URL(request.url).searchParams.get('done') ?? '';
    const { addedMessage: added, renamedMessage: renamed } = words;
    const message = new Map(Object.entries({ added, renamed })).get(done);
    return this.draw(
      member,
      message === undefined ? {} : { message: renderMessage({ tone: 'done', ...message }) },
    );
  }

  private async draw(
    member: ISignedInMember,
    { message = '', status }: Omit<IScreenBody, 'content'>,
    typed: ITypedForm = emptyForm,
  ): Promise<Response> {
    const { pages, members } = this.parts;
    const page = await pages.requirePage();
    const [people, issuers] = await Promise.all([
      members.listMembers(),
      members.listIssuers(member.id),
    ]);
    const person = people.find(({ id }) => id === member.id);
    if (person === undefined) {
      throw new RequestRefusedException(404);
    }
    const nameForm = renderNameForm(this.parts, { page, member }, { person, typed, path: '/me' });
    const screen = {
      title: words.title,
      menuPath: '/me',
      member,
      message: safeHtml`${message}${member.hasRecentSignIn ? '' : renderSignInAgain('/me')}`,
      actions: null,
      content: safeHtml`<div class="columns columns-even">${this.renderWays(member, person, issuers)}${this.renderPerson(person, nameForm)}</div>`,
    };
    return pages.toResponse(page, screen, status);
  }

  /** @returns every way that is on, and the ones the person has that are on no more. */
  private renderWays(
    member: ISignedInMember,
    person: IListedMember,
    issuers: readonly string[],
  ): SafeHtml {
    const { providers, hasEmailLink } = this.parts.signInScreen;
    const added = issuers.map((issuer) => findProviderByIssuer(providers, issuer));
    const offIssuers = issuers.filter(
      (issuer, place) =>
        added[place] === undefined && !(hasEmailLink && issuer === emailLinkRules.method),
    );
    const rows = [
      ...providers.map((provider) =>
        this.renderProvider(member, provider, added.includes(provider)),
      ),
      ...(hasEmailLink ? [this.renderEmailLink(person, issuers)] : []),
      ...offIssuers.map(
        (issuer) =>
          safeHtml`<li><div><span class="row-title">${nameIssuer(providers, issuer)}</span><p>${words.off}</p></div></li>
`,
      ),
    ];
    const list = rows.length === 0 ? '' : safeHtml`<ul class="rows">${rows}</ul>`;
    const note = rows.length === 0 ? words.none : words.link;
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${words.ways}</h2></div>
${list}<p class="panel-footer">${note}</p></section>`;
  }

  private renderProvider(
    member: ISignedInMember,
    { method, label, logo }: ISignInProvider,
    isAdded: boolean,
  ): SafeHtml {
    const add = member.hasRecentSignIn
      ? safeHtml`<form method="post" action="/me">${this.parts.forms.renderToken(member)}<input type="hidden" name="method" value="${method.name}"><button class="button button-secondary button-small">${words.add}<span class="hidden-text"> ${label}</span></button></form>`
      : '';
    const state = isAdded
      ? safeHtml`<span class="state state-ok">${renderIcon('ok')}${words.added}</span>`
      : add;
    return safeHtml`<li><span class="row-title way">${logo ?? ''}${label}</span>${state}</li>
`;
  }

  /** @returns the link by email: nobody adds it, it works for whoever has an address here and no other way to sign in. */
  private renderEmailLink({ email }: IListedMember, issuers: readonly string[]): SafeHtml {
    const isAllowed = issuers.length === 0 || issuers.includes(emailLinkRules.method);
    const why = email === null ? words.emailLinkNoEmail : words.emailLinkNotForYou;
    return email !== null && isAllowed
      ? safeHtml`<li><span class="row-title way">${renderIcon('subscribers')}${words.emailLink}</span><span class="state state-ok">${renderIcon('ok')}${words.emailLinkWorks}</span></li>
`
      : safeHtml`<li><div><span class="row-title way">${renderIcon('subscribers')}${words.emailLink}</span><p>${why}</p></div></li>
`;
  }

  private renderPerson({ name, email, role }: IListedMember, nameForm: SafeHtml): SafeHtml {
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${words.you}</h2></div>
<dl class="details"><div><dt>${peopleWords.person.name}</dt><dd>${name}</dd></div>
<div><dt>${peopleWords.person.email}</dt><dd>${email ?? words.noEmail}</dd></div>
<div><dt>${words.role}</dt><dd>${roleLabels[role]}</dd></div></dl>
${nameForm}</section>`;
  }
}
