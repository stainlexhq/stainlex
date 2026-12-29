import type { IComponent } from '@stainlex/status';

import { componentWords } from '../constants/component-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IComponentDetails } from '../interfaces/i-component-details.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { IScreenBody } from '../interfaces/i-screen-body.js';
import { renderMessage } from './admin-message.function.js';
import { type ComponentContentService, listOwnClaims } from './component-content.service.js';
import type { ComponentDetailsFormService } from './component-details-form.service.js';
import { renderStatus, renderStatusSet, toComponentPath } from './component-facts.function.js';
import { createScreenRoutes } from './component-routes.function.js';
import type { ComponentStatusFormService } from './component-status-form.service.js';
import { assertRecentSignIn } from './route-permission.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readList, readText } from './sent-form.function.js';

const { component: words, done: doneWords } = componentWords;

/** The screen of one component (F50, design appendix §D, screen 6): its status, its details, and taking it off the page. */
export class ComponentScreenService {
  /**
   * @param tools - what the screens of the components work with.
   * @param content - draws the screen.
   * @param statusForms - sets the status.
   * @param detailsForms - reads the rest.
   */
  constructor(
    private readonly tools: IComponentScreenTools,
    private readonly content: ComponentContentService,
    private readonly statusForms: ComponentStatusFormService,
    private readonly detailsForms: ComponentDetailsFormService,
  ) {}

  /** @returns the lines for the route table. */
  buildRoutes(): readonly Route[] {
    return createScreenRoutes(
      '/components/<id>',
      (request, context) => this.show(request, context),
      (request, context) => this.change(request, context),
    );
  }

  private async show(
    request: Request,
    { member, parameters }: IMemberRouteContext,
  ): Promise<Response> {
    const view = await this.tools.views.readView(member);
    const component = this.tools.views.requireListed(view.components, parameters.get('id'));
    const done = new URL(request.url).searchParams.get('done');
    const content = view.isEditor
      ? this.content.renderForms(view, component)
      : this.content.renderFacts(view, component);
    return this.toResponse(view, component, { content, message: this.renderDone(component, done) });
  }

  private async change(
    request: Request,
    { member, parameters }: IMemberRouteContext,
  ): Promise<Response> {
    const form = await request.formData();
    const view = await this.tools.views.readView(member);
    const component = this.tools.views.requireListed(view.components, parameters.get('id'));
    if (this.statusForms.isStatusForm(form)) {
      return this.statusForms.setStatus(form, view, toComponentPath(component));
    }
    switch (readText(form, 'action')) {
      case 'save':
        return this.save(form, view, component);
      case 'archive':
        return this.archive(form, view, component);
      default:
        throw new RequestRefusedException(400);
    }
  }

  /** Saves the details; or shows the form again with what does not fit, or with both versions. */
  private async save(
    form: FormData,
    view: IComponentScreenView,
    component: IComponent,
  ): Promise<Response> {
    const { changeForms, content, pages } = this.tools;
    const { page, member } = view;
    const { details, fields, errors } = this.detailsForms.readDetails(form, page.timeZone);
    if (errors.size > 0) {
      const forms = this.content.renderForms(view, component, details, errors);
      return this.toResponse(view, component, { content: forms, status: 422 });
    }
    const request = changeForms.readRequest(form, page, member);
    try {
      await content.components.change(request, component.id, fields);
    } catch (error) {
      return this.showUnsaved(error, view, component, details);
    }
    return pages.toRedirect(toComponentPath(component), { done: 'saved' });
  }

  /** @returns the form with the field the page refuses, or with both versions. */
  private async showUnsaved(
    error: unknown,
    { member }: IComponentScreenView,
    { id, name }: IComponent,
    details: IComponentDetails,
  ): Promise<Response> {
    const { views, setbacks } = this.tools;
    const refusal = this.detailsForms.readRefusal(error);
    const setback = refusal.size > 0 ? null : await setbacks.describe(error, name, member);
    // Read again: the change that came first may be newer than what this request began with.
    const view = await views.readView(member);
    const component = views.requireListed(view.components, id);
    const content =
      setback === null
        ? this.content.renderForms(view, component, details, refusal)
        : this.content.renderBothVersions(view, component, details, setback);
    return this.toResponse(view, component, { content, status: setback === null ? 422 : 409 });
  }

  /**
   * Takes the component off the page. An incident can have opened since the person read the question, so the form says which
   * ones it named, and the person is asked again about any other.
   */
  private async archive(
    form: FormData,
    view: IComponentScreenView,
    component: IComponent,
  ): Promise<Response> {
    const { changeForms, content, pages, setbacks, views } = this.tools;
    assertRecentSignIn(view.member);
    const namedIds = readList(form, 'namedBy');
    const claims = listOwnClaims(view, component);
    if (!claims.every(({ incidentId }) => namedIds.includes(incidentId))) {
      return this.askToArchive(
        view,
        component,
        words.archiveAsk(component.name),
        words.archiveAskText,
      );
    }
    const request = changeForms.readRequest(form, view.page, view.member);
    try {
      await content.components.archive(request, component.id);
    } catch (error) {
      const { title } = await setbacks.describe(error, component.name, view.member);
      const viewNow = await views.readView(view.member);
      const componentNow = views.requireListed(viewNow.components, component.id);
      return this.askToArchive(viewNow, componentNow, title, words.notArchived);
    }
    return pages.toRedirect('/components', { done: 'archived', id: component.id });
  }

  private askToArchive(
    view: IComponentScreenView,
    component: IComponent,
    title: string,
    text: string,
  ): Response {
    const message = renderMessage({ tone: 'ask', title, text });
    const question = this.content.renderArchiveQuestion(view, component);
    return this.toResponse(view, component, {
      content: safeHtml`${message}${question}`,
      status: 409,
    });
  }

  /** @returns what the last action did; nothing for an address somebody made up. */
  private renderDone(component: IComponent, done: string | null): SafeHtml | string {
    if (done === 'saved') {
      return renderMessage({ tone: 'done', title: doneWords.saved, text: componentWords.soon });
    }
    return done === 'status' ? renderStatusSet(component) : '';
  }

  private toResponse(
    view: IComponentScreenView,
    component: IComponent,
    { content, message = '', status = 200 }: IScreenBody,
  ): Response {
    const screen = {
      title: component.name,
      back: { path: '/components', label: componentWords.list.title },
      state: renderStatus(component.shownStatus),
      menuPath: '/components',
      member: view.member,
      actions: null,
      message,
      content,
    };
    return this.tools.pages.toResponse(view.page, screen, status);
  }
}
