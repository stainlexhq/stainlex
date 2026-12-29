import {
  ChangeActorKind,
  ChangeIdReusedException,
  ChangeRefusal,
  ChangeRefusedException,
  createStatusId,
} from '@stainlex/status';

import { alreadySetUpWords, notSetUpWords } from '../constants/refusal-words.constant.js';
import { setUpWords as words } from '../constants/set-up-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { ISetUpReading } from '../interfaces/i-set-up-reading.js';
import type { ISetUpScreenParts } from '../interfaces/i-set-up-screen-parts.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { ITypedForm } from '../interfaces/i-typed-form.js';
import { renderMessage } from './admin-message.function.js';
import { readPage } from './read-page.function.js';
import { requireText } from './sent-form.function.js';
import { SetUpContentService } from './set-up-content.service.js';
import { readSetUpForm } from './set-up-form.function.js';
import { emptyForm } from './typed-form.function.js';

const path = '/set-up';

/** The word in the address of the screen after the set-up. */
const publishedWord = 'published';

/**
 * The first screen of a new status page (F50, design part 1 §0.1, appendix §D): from an empty database to a live page in
 * one post.
 */
export class SetUpScreenService {
  private readonly content: SetUpContentService;

  /** @param parts - what the screen works with. */
  constructor(private readonly parts: ISetUpScreenParts) {
    this.content = new SetUpContentService(parts);
  }

  /** @returns the lines for the route table. */
  buildRoutes(): readonly Route[] {
    const read = { method: 'GET', limit: RouteLimit.read, scope: RouteScope.session } as const;
    return [
      {
        ...read,
        path: '/',
        role: MemberRole.reader,
        handle: (_request, { member }) => this.leadOn(member),
      },
      {
        ...read,
        path,
        role: MemberRole.owner,
        handle: (request, context) => this.show(request, context),
      },
      {
        method: 'POST',
        path,
        role: MemberRole.owner,
        limit: RouteLimit.write,
        scope: RouteScope.session,
        // There is nothing yet that a borrowed session could spoil, and a form that took an hour must not be lost.
        isRecentSignInNeeded: false,
        handle: (request, context) => this.publish(request, context),
      },
    ];
  }

  /**
   * Answers at Home, where every sign-in ends, while there is no page: an owner goes on to the set-up, and anybody else
   * reads who does it.
   *
   * @remarks
   * Home itself is task 1768, which takes this route over and keeps this for a page that is not there.
   */
  private async leadOn({ role }: ISignedInMember): Promise<Response> {
    if ((await readPage(this.parts.reader)) !== null) {
      throw new RequestRefusedException(404);
    }
    if (role !== MemberRole.owner) {
      const { title, text } = notSetUpWords;
      throw new RequestRefusedException(404, new Map(), { title, text });
    }
    return new Response(null, { status: 303, headers: { Location: path } });
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const isDone = new URL(request.url).searchParams.get('done') === publishedWord;
    if (isDone) {
      return this.showNextSteps(member);
    }
    return this.showForm(member, emptyForm);
  }

  /** Makes the page. The publisher sees the change by itself, as every other one. */
  private async publish(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const form = await request.formData();
    const pageId = requireText(form, 'pageId', /^[a-z0-9]{12}$/);
    const reading = readSetUpForm(form);
    if (reading.typed.errors.size > 0) {
      return this.showForm(member, reading.typed);
    }
    await this.createPage(pageId, member, reading.page);
    return this.parts.pages.toRedirect(path, { done: publishedWord });
  }

  /**
   * Makes the page once. The change has the id of the page: so the same form sent twice is one request, and its second
   * answer is that of the first.
   *
   * @throws {RequestRefusedException} 404 when somebody was first, or this form has made a page with something else in it.
   */
  private async createPage(
    pageId: string,
    { id }: ISignedInMember,
    page: ISetUpReading['page'],
  ): Promise<void> {
    const { pageSettings, secretSource } = this.parts;
    const actor = { kind: ChangeActorKind.member, id };
    try {
      await pageSettings.create(
        { seenRevision: null, change: { id: pageId, pageId, actor } },
        { ...page, suppressionKey: secretSource.createSecret() },
      );
    } catch (error) {
      const isSetUp =
        error instanceof ChangeIdReusedException ||
        (error instanceof ChangeRefusedException && error.refusal === ChangeRefusal.pageExists);
      throw isSetUp ? new RequestRefusedException(404, new Map(), alreadySetUpWords) : error;
    }
  }

  /** @returns the form, 422 when it was not filled in right; it rejects with 404 once there is a page. */
  private async showForm(member: ISignedInMember, typed: ITypedForm): Promise<Response> {
    const { random, reader, shell } = this.parts;
    if ((await readPage(reader)) !== null) {
      throw new RequestRefusedException(404, new Map(), alreadySetUpWords);
    }
    const content = this.content.renderForm(member, createStatusId(random), typed);
    const door = await shell.renderDoor(words.title, content, { hasScript: true });
    return new Response(door.toString(), {
      status: typed.errors.size > 0 ? 422 : 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  private async showNextSteps(member: ISignedInMember): Promise<Response> {
    const page = await this.parts.pages.requirePage();
    const text = this.content.renderWhereabouts();
    return this.parts.pages.toResponse(page, {
      title: words.done.title,
      menuPath: path,
      member,
      message: renderMessage({ tone: 'done', title: words.done.published, text }),
      actions: this.content.renderOpenButton(),
      content: this.content.renderNextSteps(),
    });
  }
}
