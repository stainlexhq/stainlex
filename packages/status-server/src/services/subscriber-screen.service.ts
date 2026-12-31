import {
  ChangeActorKind,
  SubscriberChannel,
  SubscriberState,
  toServiceName,
} from '@stainlex/status';

import { subscriberScreenWords as words } from '../constants/subscriber-screen-words.constant.js';
import { subscribersPath } from '../constants/subscribers-path.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IAdminMessage } from '../interfaces/i-admin-message.js';
import type { ISubscriberFilter, ISubscriberPlace } from '../interfaces/i-listed-subscriber.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { ISubscriberRecord } from '../interfaces/i-subscriber-record.js';
import type {
  ISubscriberFormRequest,
  ISubscriberListView,
  ISubscriberScreenParts,
  ISubscriberView,
} from '../interfaces/i-subscriber-screen.js';
import { renderMessage } from './admin-message.function.js';
import { describeTimes, renderZoneMarker, resolvePersonZone } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readText, requireText } from './sent-form.function.js';
import { subscribersInList } from './subscriber-content.service.js';

/** What the last action did, by the word in the address after it. */
const doneMessages: ReadonlyMap<string, IAdminMessage> = new Map<string, IAdminMessage>([
  ['deleted', { tone: 'done', ...words.done.deleted }],
  ['putBack', { tone: 'done', ...words.done.putBack }],
  ['gone', { tone: 'ask', ...words.gone }],
]);

/** @returns one of the words of a list; `undefined` for a word somebody made up. */
function readWord<TWord extends string>(
  words: Readonly<Record<string, TWord>>,
  text: string | null,
): TWord | undefined {
  return Object.values(words).find((word) => word === text);
}

/** @returns beside whom a button of the list leads; `undefined` for the beginning, and for what is none of ours. */
function readPlace(query: URLSearchParams): ISubscriberPlace | undefined {
  const newer = query.get('newer');
  const [, createdAt, id] =
    /^(\d{1,15})-([\w-]{1,64})$/.exec(newer ?? query.get('older') ?? '') ?? [];
  if (createdAt === undefined || id === undefined) return undefined;
  return { createdAt: Number(createdAt), id, isNewer: newer !== null };
}

/** @returns a file to save. */
function toFile(text: string, name: string, type: string): Response {
  return new Response(text, {
    headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"` },
  });
}

/** @returns a value as a JSON file to save. */
function toJsonFile(value: object, name: string): Response {
  return toFile(`${JSON.stringify(value, null, 2)}\n`, name, 'application/json');
}

/**
 * The screen of the subscribers (F50, SP-88 to SP-91; design part 3 §17, appendix §D, screen 10): how many there are and how the
 * mail stands, for everybody; and for owners who they are, with the ways to find, download, delete and put back.
 *
 * @remarks
 * Whatever is typed or found comes and goes in the body of a form, and the address of a person's screen has their id: an email
 * address in an address would stay in the logs of proxies and in the browser.
 */
export class SubscriberScreenService {
  /** What each button does, by the word it sends. */
  private readonly actions: ReadonlyMap<
    string,
    (sent: ISubscriberFormRequest) => Promise<Response>
  >;

  /** @param parts - what the screen works with. */
  constructor(private readonly parts: ISubscriberScreenParts) {
    this.actions = new Map([
      ['find', this.find.bind(this)],
      ['export', this.exportAll.bind(this)],
      ['exportPerson', this.exportPerson.bind(this)],
      ['delete', this.delete.bind(this)],
      ['putBack', this.putBack.bind(this)],
    ]);
  }

  /** @returns the lines for the route table: everybody may look, and only an owner sees or does more than counts. */
  buildRoutes(): readonly Route[] {
    const screen = { path: subscribersPath, scope: RouteScope.session } as const;
    return [
      {
        ...screen,
        method: 'GET',
        role: MemberRole.viewer,
        limit: RouteLimit.read,
        handle: (request, context) => this.show(request, context),
      },
      {
        ...screen,
        method: 'POST',
        role: MemberRole.owner,
        limit: RouteLimit.write,
        isRecentSignInNeeded: true,
        handle: (request, context) => this.act(request, context),
      },
    ];
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const query = new URL(request.url).searchParams;
    const view = await this.readView(request, member);
    const done = doneMessages.get(query.get('done') ?? '');
    const message = safeHtml`${renderZoneMarker()}${done === undefined ? '' : renderMessage(done)}`;
    if (member.role !== MemberRole.owner || !member.hasRecentSignIn) {
      return this.answerCounts(view, request);
    }
    const personId = query.get('person');
    if (personId !== null) return this.answerPerson(view, personId, message);
    const filter: ISubscriberFilter = {
      channel: readWord(SubscriberChannel, query.get('channel')),
      state: readWord(SubscriberState, query.get('state')),
    };
    return this.answerList(view, await this.readList(view, filter, readPlace(query)), message);
  }

  private async act(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const form = await request.formData();
    const act = this.actions.get(readText(form, 'action'));
    if (act === undefined) {
      throw new RequestRefusedException(400);
    }
    return act({ form, view: await this.readView(request, member) });
  }

  /** Looks for an address, or a part of one. When it finds one person alone, it opens their screen. */
  private async find({ form, view }: ISubscriberFormRequest): Promise<Response> {
    const list = await this.readList(view, { text: readText(form, 'text') });
    const [only] = list.subscribers;
    return only !== undefined && list.total === 1
      ? this.parts.pages.toRedirect(subscribersPath, { person: only.id })
      : this.answerList(view, list, renderZoneMarker());
  }

  private async exportAll({ form, view }: ISubscriberFormRequest): Promise<Response> {
    const { exports } = this.parts;
    const actor = { kind: ChangeActorKind.member, id: view.member.id };
    return requireText(form, 'format', /^(?:csv|json)$/) === 'csv'
      ? toFile(await exports.exportCsv(actor), 'subscribers.csv', 'text/csv; charset=utf-8')
      : toJsonFile(await exports.exportAll(actor), 'subscribers.json');
  }

  private exportPerson(sent: ISubscriberFormRequest): Promise<Response> {
    return this.withPerson(sent, async (record) =>
      toJsonFile(await this.parts.records.collectExport(record), 'subscriber.json'),
    );
  }

  private delete(sent: ISubscriberFormRequest): Promise<Response> {
    return this.withPerson(sent, async ({ id }) => {
      await this.parts.changes.delete(this.readRequest(sent), id);
      return this.parts.pages.toRedirect(subscribersPath, { done: 'deleted' });
    });
  }

  /** Puts somebody back whose address was refused. For anybody else there is nothing to do, and nothing to log. */
  private putBack(sent: ISubscriberFormRequest): Promise<Response> {
    return this.withPerson(sent, async ({ id, state }) => {
      if (state !== SubscriberState.quarantined) {
        return this.parts.pages.toRedirect(subscribersPath, { person: id });
      }
      await this.parts.changes.putBack(this.readRequest(sent), id);
      return this.parts.pages.toRedirect(subscribersPath, { person: id, done: 'putBack' });
    });
  }

  /** Does something with the person a form names; or says that they are gone, as after a form that was sent twice. */
  private async withPerson(
    { form }: ISubscriberFormRequest,
    act: (record: ISubscriberRecord) => Promise<Response>,
  ): Promise<Response> {
    const record = await this.parts.records.findById(readText(form, 'personId'));
    return record === null
      ? this.parts.pages.toRedirect(subscribersPath, { done: 'gone' })
      : act(record);
  }

  private readRequest({
    form,
    view: { member, page },
  }: ISubscriberFormRequest): ReturnType<ISubscriberScreenParts['changeForms']['readRequest']> {
    return this.parts.changeForms.readRequest(form, page, member);
  }

  private async readView(request: Request, member: ISignedInMember): Promise<ISubscriberView> {
    const page = await this.parts.pages.requirePage();
    const zone = resolvePersonZone(request, page.timeZone);
    return { page, member, zone, nowMs: this.parts.clock.now().getTime() };
  }

  private async readList(
    { page }: Pick<ISubscriberView, 'page'>,
    filter: ISubscriberFilter,
    place?: ISubscriberPlace,
  ): Promise<ISubscriberListView> {
    const { lists } = this.parts;
    const part = await lists.listNewest(page.id, filter, subscribersInList, place);
    // Everybody beyond the place may have left since the button was drawn.
    return part.subscribers.length === 0 && place !== undefined
      ? this.readList({ page }, filter)
      : { ...part, filter };
  }

  /**
   * Answers with counts: for everybody who is no owner, and for an owner whose sign-in is old, with the way to a new one. Nobody
   * who finds a browser open can turn the pages of all addresses.
   */
  private async answerCounts(view: ISubscriberView, { url }: Request): Promise<Response> {
    const isOwner = view.member.role === MemberRole.owner;
    const { search } = new URL(url);
    const { content, lists, queue } = this.parts;
    const [counts, mail] = await Promise.all([
      lists.countAll(view.page.id),
      queue.read(view.page.id),
    ]);
    return this.answer(view, counts, {
      message: safeHtml`${renderZoneMarker()}${queue.renderPause(mail, view)}`,
      content: safeHtml`<div class="stack">${isOwner ? content.renderSignInAgain(`${subscribersPath}${search}`) : ''}${content.renderCounts(counts, false)}${queue.renderPanel(mail, isOwner)}</div>`,
    });
  }

  /** Answers an owner with a list, and the counts beside it. */
  private async answerList(
    view: ISubscriberView,
    list: ISubscriberListView,
    message: SafeHtml,
  ): Promise<Response> {
    const { content, lists, queue } = this.parts;
    const [counts, mail] = await Promise.all([
      lists.countAll(view.page.id),
      queue.read(view.page.id),
    ]);
    const isUsed = counts.length > 0;
    return this.answer(view, counts, {
      message: safeHtml`${message}${queue.renderPause(mail, view)}`,
      content: safeHtml`<div class="columns"><div class="stack">${isUsed ? content.renderFind(view, list.filter.text ?? '') : ''}${content.renderList(view, list)}</div>
<div class="stack">${content.renderCounts(counts, true)}${queue.renderPanel(mail, true)}${isUsed ? content.renderExport(view) : ''}</div></div>`,
    });
  }

  private answer(
    { member, page, zone }: ISubscriberView,
    counts: Awaited<ReturnType<ISubscriberScreenParts['lists']['countAll']>>,
    body: { message: SafeHtml; content: SafeHtml },
  ): Response {
    const activeCount = counts
      .filter(({ state }) => state === SubscriberState.active)
      .reduce((sum, { count }) => sum + count, 0);
    const summary = words.summary(activeCount, toServiceName(page.brand.name));
    return this.parts.pages.toResponse(page, {
      ...{ title: words.title, menuPath: subscribersPath, member, actions: null, ...body },
      note: safeHtml`<p class="muted">${summary} ${describeTimes(zone)}</p>`,
    });
  }

  private async answerPerson(
    view: ISubscriberView,
    id: string,
    message: SafeHtml,
  ): Promise<Response> {
    const { pages, personContent, records } = this.parts;
    const { member, page } = view;
    const record = await records.findById(id);
    if (record === null) {
      throw new RequestRefusedException(404);
    }
    const file = await records.collectExport(record);
    return pages.toResponse(page, {
      // The tab's title stays in the history of the browser, and with it the address would.
      ...{ title: record.address, tabTitle: words.person.tabTitle },
      ...{ menuPath: subscribersPath, member, actions: null },
      back: { path: subscribersPath, label: words.title },
      message,
      content: personContent.renderPerson(view, { record, file }),
    });
  }
}
