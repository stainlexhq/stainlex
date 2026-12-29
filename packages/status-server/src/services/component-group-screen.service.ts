import type { IComponentGroup } from '@stainlex/status';

import { componentWords } from '../constants/component-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { IGroupDetails } from '../interfaces/i-group-details.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { IScreenBody } from '../interfaces/i-screen-body.js';
import { renderMessage } from './admin-message.function.js';
import { checkComponentTexts } from './check-component-texts.function.js';
import type { ComponentGroupContentService } from './component-group-content.service.js';
import { createScreenRoutes } from './component-routes.function.js';
import { assertRecentSignIn } from './route-permission.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readList, readOptionalText, readText } from './sent-form.function.js';

const { group: words, done: doneWords } = componentWords;

/** The screen of one group (F50, SP-11, SP-12; design appendix §D, screen 6): its name, its description, what is in it. */
export class ComponentGroupScreenService {
  /**
   * @param tools - what the screens of the components work with.
   * @param content - draws the screen.
   */
  constructor(
    private readonly tools: IComponentScreenTools,
    private readonly content: ComponentGroupContentService,
  ) {}

  /** @returns the lines for the route table. */
  buildRoutes(): readonly Route[] {
    return createScreenRoutes(
      '/components/groups/<id>',
      (request, context) => this.show(request, context),
      (request, context) => this.change(request, context),
    );
  }

  private async show(
    request: Request,
    { member, parameters }: IMemberRouteContext,
  ): Promise<Response> {
    const view = await this.tools.views.readView(member);
    const group = this.tools.views.requireListed(view.groups, parameters.get('id'));
    const message = this.renderDone(group, new URL(request.url).searchParams.get('done'));
    const content = view.isEditor
      ? this.content.renderForms(view, group)
      : this.content.renderFacts(view, group);
    return this.toResponse(view, group, { content, message });
  }

  private async change(
    request: Request,
    { member, parameters }: IMemberRouteContext,
  ): Promise<Response> {
    const form = await request.formData();
    const view = await this.tools.views.readView(member);
    const group = this.tools.views.requireListed(view.groups, parameters.get('id'));
    switch (readText(form, 'action')) {
      case 'save':
        return this.save(form, view, group);
      case 'delete':
        return this.delete(form, view, group);
      default:
        throw new RequestRefusedException(400);
    }
  }

  /** Saves the group; or shows the form again with what does not fit, or with both versions. */
  private async save(
    form: FormData,
    view: IComponentScreenView,
    group: IComponentGroup,
  ): Promise<Response> {
    const { changeForms, content, pages } = this.tools;
    const details = this.readDetails(form, view, group);
    const { name, description, componentIds } = details;
    const errors = checkComponentTexts(name, description);
    if (errors.size > 0) {
      const forms = this.content.renderForms(view, group, details, errors);
      return this.toResponse(view, group, { content: forms, status: 422 });
    }
    const request = changeForms.readRequest(form, view.page, view.member);
    const fields = { name, description: readOptionalText(form, 'description'), componentIds };
    try {
      await content.componentGroups.change(request, group.id, fields);
    } catch (error) {
      return this.showBothVersions(error, view, group, details);
    }
    return pages.toRedirect(this.content.toPath(group), { done: 'saved' });
  }

  /** @returns the person's own version beside the present one, which is read again because it may be newer than this request. */
  private async showBothVersions(
    error: unknown,
    { member }: IComponentScreenView,
    { id, name }: IComponentGroup,
    details: IGroupDetails,
  ): Promise<Response> {
    const { setbacks, views } = this.tools;
    const setback = await setbacks.describe(error, name, member);
    const view = await views.readView(member);
    const group = views.requireListed(view.groups, id);
    const content = this.content.renderBothVersions(view, group, details, setback);
    return this.toResponse(view, group, { content, status: 409 });
  }

  /**
   * Reads a sent form. The boxes say what the person changed, and not what the group is to be: a component that somebody
   * else put in since stays, though this form has no tick for it.
   */
  private readDetails(
    form: FormData,
    view: IComponentScreenView,
    group: IComponentGroup,
  ): IGroupDetails {
    const listedIds = new Set(view.components.map(({ id }) => id));
    const tickedIds = readList(form, 'componentIds').filter((id) => listedIds.has(id));
    const seenIds = readList(form, 'seenIds');
    const keptIds = this.content
      .listMemberIds(view, group)
      .filter((id) => tickedIds.includes(id) || !seenIds.includes(id));
    const addedIds = tickedIds.filter((id) => !seenIds.includes(id));
    return {
      name: readText(form, 'name'),
      description: readText(form, 'description'),
      componentIds: [...new Set([...keptIds, ...addedIds])],
    };
  }

  /** Deletes the group; its components stay. */
  private async delete(
    form: FormData,
    view: IComponentScreenView,
    group: IComponentGroup,
  ): Promise<Response> {
    const { changeForms, content, pages, setbacks, views } = this.tools;
    assertRecentSignIn(view.member);
    const request = changeForms.readRequest(form, view.page, view.member);
    try {
      await content.componentGroups.delete(request, group.id);
    } catch (error) {
      const { title } = await setbacks.describe(error, group.name, view.member);
      const viewNow = await views.readView(view.member);
      const groupNow = views.requireListed(viewNow.groups, group.id);
      const message = renderMessage({ tone: 'ask', title, text: words.notDeleted });
      const question = this.content.renderDeleteQuestion(viewNow, groupNow);
      return this.toResponse(viewNow, groupNow, {
        content: safeHtml`${message}${question}`,
        status: 409,
      });
    }
    return pages.toRedirect('/components', { done: 'groupDeleted' });
  }

  /** @returns what the last action did; nothing for an address somebody made up. */
  private renderDone({ name }: IComponentGroup, done: string | null): SafeHtml | string {
    if (done === 'added') {
      const title = doneWords.groupAdded(name);
      return renderMessage({ tone: 'done', title, text: doneWords.groupAddedText });
    }
    return done === 'saved'
      ? renderMessage({ tone: 'done', title: doneWords.saved, text: componentWords.soon })
      : '';
  }

  private toResponse(
    view: IComponentScreenView,
    group: IComponentGroup,
    { content, message = '', status = 200 }: IScreenBody,
  ): Response {
    const screen = {
      title: group.name,
      back: { path: '/components', label: componentWords.list.title },
      menuPath: '/components',
      member: view.member,
      actions: null,
      message,
      content,
    };
    return this.tools.pages.toResponse(view.page, screen, status);
  }
}
