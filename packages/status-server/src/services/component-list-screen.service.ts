import { componentWords } from '../constants/component-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { IShortFormFault } from '../interfaces/i-short-form-fault.js';
import { renderMessage } from './admin-message.function.js';
import { checkComponentTexts } from './check-component-texts.function.js';
import { renderStatusSet } from './component-facts.function.js';
import type { ComponentListContentService } from './component-list-content.service.js';
import type { ComponentOrderScreenService } from './component-order-screen.service.js';
import { createScreenRoutes } from './component-routes.function.js';
import type { ComponentStatusFormService } from './component-status-form.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readOptionalText, readText } from './sent-form.function.js';

const { list: words, done: doneWords } = componentWords;

const listPath = '/components';

/**
 * The list of the components (F50, design appendix §D, screen 6): every status is one choice and one press away. New
 * components and groups are made beside it, and `?view=order` puts them in order.
 */
export class ComponentListScreenService {
  /**
   * @param tools - what the screens of the components work with.
   * @param content - draws the list.
   * @param statusForms - sets a status.
   * @param orderScreen - puts the list in order.
   */
  constructor(
    private readonly tools: IComponentScreenTools,
    private readonly content: ComponentListContentService,
    private readonly statusForms: ComponentStatusFormService,
    private readonly orderScreen: ComponentOrderScreenService,
  ) {}

  /** @returns the lines for the route table. */
  buildRoutes(): readonly Route[] {
    return createScreenRoutes(
      listPath,
      (request, context) => this.show(request, context),
      (request, context) => this.change(request, context),
    );
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const view = await this.tools.views.readView(member);
    const { searchParams } = new URL(request.url);
    if (view.isEditor && searchParams.get('view') === 'order') {
      const [id, direction] = [searchParams.get('moved'), searchParams.get('by')];
      const moved = id === null || direction === null ? null : { id, direction };
      return this.orderScreen.showOrder(view, moved);
    }
    const message = this.renderDone(view, searchParams.get('done'), searchParams.get('id'));
    return this.showList(view, message, null);
  }

  /** Does what the pressed button says: a status, a move, or something new. */
  private async change(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const form = await request.formData();
    const view = await this.tools.views.readView(member);
    if (this.statusForms.isStatusForm(form)) {
      return this.statusForms.setStatus(form, view, listPath);
    }
    if (this.orderScreen.isOrderForm(form)) {
      return this.orderScreen.moveRow(form, view);
    }
    const action = readText(form, 'action');
    if (action !== 'addComponent' && action !== 'addGroup') {
      throw new RequestRefusedException(400);
    }
    return this.add(form, view, action);
  }

  /** Makes a component, which stays on this screen, or a group, which goes on to its own to choose its components. */
  private async add(
    form: FormData,
    view: IComponentScreenView,
    action: 'addComponent' | 'addGroup',
  ): Promise<Response> {
    const { changeForms, setbacks, pages, content } = this.tools;
    const isGroup = action === 'addGroup';
    const name = readText(form, isGroup ? 'groupName' : 'name');
    const error = checkComponentTexts(name).get('name');
    if (error !== undefined) {
      return this.showList(view, '', { action, name, error });
    }
    const request = changeForms.readRequest(form, view.page, view.member);
    const groupId = readOptionalText(form, 'groupId');
    try {
      const { target } = isGroup
        ? await content.componentGroups.create(request, { name })
        : await content.components.create(request, { name, groupId });
      const path = isGroup ? `/components/groups/${target.id}` : listPath;
      return pages.toRedirect(path, { done: 'added', id: target.id });
    } catch (failure) {
      const { title, text } = await setbacks.describe(failure, name, view.member);
      const message = renderMessage({ tone: 'ask', title, text });
      return this.showList(view, message, { action, name });
    }
  }

  /** @returns the list; 422 or 409 when it answers a form that was not saved. */
  private showList(
    view: IComponentScreenView,
    message: SafeHtml | string,
    fault: IShortFormFault | null,
  ): Response {
    const canOrder = view.isEditor && view.components.length + view.groups.length > 1;
    const screen = {
      title: words.title,
      menuPath: listPath,
      member: view.member,
      actions: canOrder
        ? safeHtml`<a class="button button-secondary" href="/components?view=order">${words.changeOrder}</a>`
        : null,
      message,
      content: this.content.renderContent(view, fault),
    };
    const faultStatus = fault?.error === undefined ? 409 : 422;
    return this.tools.pages.toResponse(view.page, screen, fault === null ? 200 : faultStatus);
  }

  /** @returns what the last action did, as far as it is still so; nothing for an address somebody made up. */
  private renderDone(
    { components, archivedComponents }: IComponentScreenView,
    done: string | null,
    id: string | null,
  ): SafeHtml | string {
    if (done === 'groupDeleted') {
      const { groupDeleted: title, groupDeletedText: text } = doneWords;
      return renderMessage({ tone: 'done', title, text });
    }
    const component = components.find((candidate) => candidate.id === id);
    const archived = archivedComponents.find((candidate) => candidate.id === id);
    if (done === 'archived' && archived !== undefined) {
      const title = doneWords.archived(archived.name);
      return renderMessage({ tone: 'done', title, text: doneWords.archivedText });
    }
    if (component === undefined) {
      return '';
    }
    if (done === 'added') {
      const text = safeHtml`${componentWords.soon} <a href="${listPath}/${component.id}">${doneWords.addMore}</a>`;
      return renderMessage({ tone: 'done', title: doneWords.added(component.name), text });
    }
    return done === 'status' ? renderStatusSet(component) : '';
  }
}
