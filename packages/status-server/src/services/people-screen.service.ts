import { ChangeIdReusedException } from '@stainlex/status';

import { peopleDoneWords, peopleWords } from '../constants/people-words.constant.js';
import { MemberChangeRefusal } from '../enums/member-change-refusal.enum.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { MemberChangeRefusedException } from '../exceptions/member-change-refused.exception.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IListedMember } from '../interfaces/i-listed-member.js';
import type { IPeopleListBody } from '../interfaces/i-people-list-body.js';
import type { IPeopleRequest } from '../interfaces/i-people-request.js';
import type { IPeopleScreenTools } from '../interfaces/i-people-screen-tools.js';
import type { IPeopleView } from '../interfaces/i-people-view.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { IScreenBody } from '../interfaces/i-screen-body.js';
import type { IPersonZone } from '../interfaces/i-person-zone.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { ITypedForm } from '../interfaces/i-typed-form.js';
import { renderMessage } from './admin-message.function.js';
import { isKeyAlive } from './api-key.service.js';
import { readKeyForm, readMemberForm, readNameForm, readRole } from './people-form.function.js';
import { toPersonPath } from './person-path.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readText } from './sent-form.function.js';
import { renderZoneMarker, resolvePersonZone } from './person-zone.function.js';
import { renderSignInAgain } from './sign-in-again.function.js';
import { emptyForm } from './typed-form.function.js';

const { key: keyWords } = peopleWords;

/** @returns a form in which one field does not fit. */
function toFaultyForm(values: ITypedForm['values'], name: string, error: string): ITypedForm {
  return { values, errors: new Map([[name, error]]) };
}

/**
 * The screen "People and keys" (F50, SP-126, SP-174; design appendix §D, screen 7): who may come in, as what, and the keys
 * of the API. One person has a screen of their own at the same address.
 */
export class PeopleScreenService {
  /** What each button does, by the word it sends. */
  private readonly actions: ReadonlyMap<string, (sent: IPeopleRequest) => Promise<Response>>;

  /** @param tools - what the screen works with. */
  constructor(private readonly tools: IPeopleScreenTools) {
    this.actions = new Map([
      ['add', this.add.bind(this)],
      ['rename', this.rename.bind(this)],
      ['changeRole', this.changeRole.bind(this)],
      ['switchOff', this.switchOff.bind(this)],
      ['letBackIn', this.letBackIn.bind(this)],
      ['endSessions', this.endSessions.bind(this)],
      ['makeKey', this.makeKey.bind(this)],
      ['endKey', this.endKey.bind(this)],
    ]);
  }

  /** @returns the lines for the route table. */
  buildRoutes(): readonly Route[] {
    const screen = { path: '/people', role: MemberRole.owner, scope: RouteScope.session } as const;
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
        isRecentSignInNeeded: true,
        handle: (request, context) => this.change(request, context),
      },
    ];
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const query = new URL(request.url).searchParams;
    const view = await this.readView(request, member);
    const personId = query.get('person');
    const done = query.get('done') ?? '';
    if (personId === null) {
      return this.toListResponse(view, {
        message: this.renderDone(view, done, query.get('about') ?? ''),
        isMakingKey: query.get('add') === 'key',
      });
    }
    const person = this.requirePerson(view, personId);
    return this.toPersonResponse(view, person, { message: this.renderDone(view, done, personId) });
  }

  private async change(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const form = await request.formData();
    const act = this.actions.get(readText(form, 'action'));
    if (act === undefined) {
      throw new RequestRefusedException(400);
    }
    const view = await this.readView(request, member);
    try {
      return await act({
        form,
        view,
        request: this.tools.changeForms.readRequest(form, view.page, member),
      });
    } catch (error) {
      if (!(error instanceof ChangeIdReusedException)) throw error;
      const message = renderMessage({ tone: 'ask', ...peopleWords.formUsed });
      return this.toListResponse(view, { message, status: 409 });
    }
  }

  private async add({ form, view, request }: IPeopleRequest): Promise<Response> {
    const { typed, value } = readMemberForm(form);
    if (value === null) {
      return this.toListResponse(view, { status: 422 }, typed);
    }
    try {
      const id = await this.tools.memberChanges.add(request, value);
      return this.tools.pages.toRedirect('/people', { done: 'add', about: id });
    } catch (error) {
      if (!(error instanceof MemberChangeRefusedException)) throw error;
      const faulty = toFaultyForm(typed.values, 'email', error.message);
      return this.toListResponse(await this.refreshView(view), { status: 422 }, faulty);
    }
  }

  private async rename({ form, view, request }: IPeopleRequest): Promise<Response> {
    const person = this.requirePerson(view, readText(form, 'memberId'));
    const { typed, value } = readNameForm(form);
    if (value === null) {
      return this.toPersonResponse(view, person, { status: 422 }, typed);
    }
    const names = { name: value, oldName: person.name };
    await this.tools.memberChanges.rename(request, person.id, names);
    return this.toDonePerson(person, 'rename');
  }

  private async changeRole({ form, view, request }: IPeopleRequest): Promise<Response> {
    const person = this.requirePerson(view, readText(form, 'memberId'));
    const role = readRole(form);
    if (role === null) {
      const typed = toFaultyForm(new Map(), 'role', peopleWords.errors.choice);
      return this.toPersonResponse(view, person, { status: 422 }, typed);
    }
    return this.changeWithOwnerLeft(view, person, async () => {
      if (role !== person.role) {
        await this.tools.memberChanges.changeRole(request, person.id, role);
      }
      // Whoever gave up the role themselves can no longer open this screen.
      return person.id === view.member.id && role !== MemberRole.owner
        ? new Response(null, { status: 303, headers: { Location: '/me' } })
        : this.toDonePerson(person, 'changeRole');
    });
  }

  private async switchOff({ form, view, request }: IPeopleRequest): Promise<Response> {
    const person = this.requirePerson(view, readText(form, 'memberId'));
    return this.changeWithOwnerLeft(view, person, async () => {
      const endedKeyIds =
        readText(form, 'endKeys') === 'on'
          ? view.keys
              .filter((key) => key.makerId === person.id && isKeyAlive(key, view.nowMs))
              .map(({ id }) => id)
          : [];
      await this.tools.memberChanges.switchOff(request, person.id, endedKeyIds);
      return this.toDonePerson(person, endedKeyIds.length > 0 ? 'switchOffWithKeys' : 'switchOff');
    });
  }

  private async letBackIn({ form, view, request }: IPeopleRequest): Promise<Response> {
    const person = this.requirePerson(view, readText(form, 'memberId'));
    await this.tools.memberChanges.letBackIn(request, person.id);
    return this.toDonePerson(person, 'letBackIn');
  }

  private async endSessions({ form, view, request }: IPeopleRequest): Promise<Response> {
    const person = this.requirePerson(view, readText(form, 'memberId'));
    await this.tools.memberChanges.endSessions(request, person.id);
    return person.id === view.member.id
      ? new Response(null, { status: 303, headers: { Location: '/sign-in' } })
      : this.toDonePerson(person, 'endSessions');
  }

  /** Makes a key, and shows it on this answer: an address or a cookie would keep it. */
  private async makeKey({ form, view, request }: IPeopleRequest): Promise<Response> {
    const { typed, value } = readKeyForm(form);
    if (value === null) {
      return this.toListResponse(view, { status: 422 }, typed);
    }
    const secret = await this.tools.keys.makeKey(request, value);
    const viewNow = await this.refreshView(view);
    if (secret === null) {
      const message = renderMessage({
        tone: 'ask',
        title: keyWords.againTitle,
        text: keyWords.againText,
      });
      return this.toListResponse(viewNow, { message, status: 409 });
    }
    const message = renderMessage({
      tone: 'done',
      title: keyWords.madeTitle,
      text: keyWords.madeText,
    });
    const newKey = this.tools.keyContent.renderNewKey(value.name, secret);
    return this.toListResponse(viewNow, { message, newKey });
  }

  private async endKey({ form, request }: IPeopleRequest): Promise<Response> {
    await this.tools.keys.endKey(request, readText(form, 'keyId'));
    return this.tools.pages.toRedirect('/people', { done: 'endKey' });
  }

  /** Makes a change to a person; or shows them as they are, when the page would be left without an owner. */
  private async changeWithOwnerLeft(
    view: IPeopleView,
    person: IListedMember,
    makeChange: () => Promise<Response>,
  ): Promise<Response> {
    try {
      return await makeChange();
    } catch (error) {
      const isLastOwner =
        error instanceof MemberChangeRefusedException &&
        error.refusal === MemberChangeRefusal.lastOwner;
      if (!isLastOwner) throw error;
      const viewNow = await this.refreshView(view);
      const message = renderMessage({
        tone: 'bad',
        title: peopleWords.notChanged,
        text: error.message,
      });
      return this.toPersonResponse(viewNow, this.requirePerson(viewNow, person.id), {
        message,
        status: 409,
      });
    }
  }

  private async readView(request: Request, member: ISignedInMember): Promise<IPeopleView> {
    const page = await this.tools.pages.requirePage();
    return this.buildView(page, member, resolvePersonZone(request, page.timeZone));
  }

  /** @returns what the screen shows after a change, or after one that was not made. */
  private async refreshView({ member, zone }: IPeopleView): Promise<IPeopleView> {
    return this.buildView(await this.tools.pages.requirePage(), member, zone);
  }

  private async buildView(
    page: IPeopleView['page'],
    member: ISignedInMember,
    zone: IPersonZone,
  ): Promise<IPeopleView> {
    const { members, keys, clock } = this.tools;
    const [people, apiKeys] = await Promise.all([members.listMembers(), keys.listKeys()]);
    return { page, member, zone, members: people, keys: apiKeys, nowMs: clock.now().getTime() };
  }

  private requirePerson({ members }: IPeopleView, id: string): IListedMember {
    const person = members.find((member) => member.id === id);
    if (person === undefined) {
      throw new RequestRefusedException(404);
    }
    return person;
  }

  private toDonePerson({ id }: IListedMember, done: string): Response {
    return this.tools.pages.toRedirect('/people', { person: id, done });
  }

  /** @returns what the last action did, by the words of the address; nothing for words that are not ours. */
  private renderDone({ members }: IPeopleView, done: string, personId: string): SafeHtml | string {
    if (done === 'endKey') {
      return renderMessage({ tone: 'done', title: keyWords.endedTitle, text: '' });
    }
    const words = peopleDoneWords.get(done);
    const person = members.find(({ id }) => id === personId);
    return words === undefined || person === undefined
      ? renderZoneMarker()
      : renderMessage({ tone: 'done', title: `${person.name} ${words}`, text: '' });
  }

  private toListResponse(
    view: IPeopleView,
    { message = '', newKey, status, isMakingKey = false }: IPeopleListBody,
    typed: ITypedForm = emptyForm,
  ): Response {
    const { pages, peopleContent, keyContent } = this.tools;
    const { page, member } = view;
    const lists = safeHtml`${newKey ?? ''}${peopleContent.renderList(view)}${keyContent.renderList(view)}`;
    const content = member.hasRecentSignIn
      ? safeHtml`<div class="columns columns-even"><div class="stack">${lists}</div>
<div class="stack">${peopleContent.renderAddForm(view, typed)}${keyContent.renderMakeForm(view, typed, isMakingKey)}</div></div>`
      : safeHtml`<div class="stack">${lists}</div>`;
    return pages.toResponse(
      page,
      {
        title: peopleWords.title,
        menuPath: '/people',
        member,
        message: safeHtml`${message}${member.hasRecentSignIn ? '' : renderSignInAgain('/people')}`,
        actions: null,
        content,
      },
      status,
    );
  }

  private async toPersonResponse(
    view: IPeopleView,
    person: IListedMember,
    { message = '', status }: Omit<IScreenBody, 'content'>,
    typed: ITypedForm = emptyForm,
  ): Promise<Response> {
    const { pages, members, peopleContent } = this.tools;
    const { page, member } = view;
    const issuers = await members.listIssuers(person.id);
    const signInAgain = member.hasRecentSignIn ? '' : renderSignInAgain(toPersonPath(person.id));
    return pages.toResponse(
      page,
      {
        title: person.name,
        back: { path: '/people', label: peopleWords.title },
        menuPath: '/people',
        member,
        message: safeHtml`${message}${signInAgain}`,
        ...(person.disabledAt === null ? {} : { state: peopleContent.renderSwitchedOff() }),
        actions: null,
        content: peopleContent.renderPerson(view, person, issuers, typed),
      },
      status,
    );
  }
}
