import { type ITemplate, TemplateKind } from '@stainlex/status';

import { templateWords } from '../constants/template-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IComponentScreenTools } from '../interfaces/i-component-screen-tools.js';
import type { IComponentScreenView } from '../interfaces/i-component-screen-view.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { IScreenBody } from '../interfaces/i-screen-body.js';
import type { ITemplateDetails } from '../interfaces/i-template-details.js';
import { renderMessage } from './admin-message.function.js';
import { createScreenRoutes } from './component-routes.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readText } from './sent-form.function.js';
import type { TemplateContentService } from './template-content.service.js';
import { checkTemplateTexts, readTemplateDetails } from './template-form.function.js';

const path = '/templates';

const { done: doneWords } = templateWords;

/** The screen of the templates (F50, SP-40, SP-64; design appendix §D, screen 12): the list, and the forms that change it. */
export class TemplateScreenService {
  /**
   * @param tools - what the screens of the admin that change the page work with.
   * @param content - draws the screen.
   */
  constructor(
    private readonly tools: IComponentScreenTools,
    private readonly content: TemplateContentService,
  ) {}

  /** @returns the lines for the route table: a viewer may look, an editor may change. */
  buildRoutes(): readonly Route[] {
    return createScreenRoutes(
      path,
      (request, context) => this.show(request, context),
      (request, context) => this.change(request, context),
    );
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const view = await this.tools.views.readView(member);
    const templates = await this.tools.content.templates.list(view.page.id);
    const params = new URL(request.url).searchParams;
    const editing = view.isEditor
      ? templates.find(({ id }) => id === params.get('edit'))
      : undefined;
    const message = this.renderDone(params.get('done'));
    if (editing !== undefined) {
      const form = this.content.renderEdit(
        view,
        editing,
        this.content.toDetails(editing),
        new Map(),
      );
      const content = safeHtml`<div class="stack">${form}${this.content.renderDelete(view, editing)}</div>`;
      return this.toResponse(view, { content, message }, editing);
    }
    const add = this.content.renderAdd(view, this.content.createDetails(), new Map());
    const list = this.content.renderList(view, templates);
    return this.toResponse(view, {
      content: safeHtml`<div class="stack">${list}${view.isEditor ? add : ''}</div>`,
      message,
    });
  }

  private async change(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const form = await request.formData();
    const view = await this.tools.views.readView(member);
    const templates = await this.tools.content.templates.list(view.page.id);
    const action = readText(form, 'action');
    if (action === 'create') {
      return this.create(form, view, templates);
    }
    const template = templates.find(({ id }) => id === readText(form, 'templateId'));
    if (template === undefined) {
      throw new RequestRefusedException(404);
    }
    switch (action) {
      case 'save':
        return this.save(form, view, template);
      case 'delete':
        return this.delete(form, view, template);
      default:
        throw new RequestRefusedException(400);
    }
  }

  /** Adds the template; or shows the form again with what does not fit. */
  private async create(
    form: FormData,
    view: IComponentScreenView,
    templates: readonly ITemplate[],
  ): Promise<Response> {
    const kind = Object.values(TemplateKind).find(
      (known) => String(known) === readText(form, 'kind'),
    );
    if (kind === undefined) {
      throw new RequestRefusedException(400);
    }
    const details = readTemplateDetails(form, view.components, kind);
    const errors = checkTemplateTexts(details);
    if (errors.size > 0) {
      const list = this.content.renderList(view, templates);
      const add = this.content.renderAdd(view, details, errors);
      return this.toResponse(view, {
        content: safeHtml`<div class="stack">${list}${add}</div>`,
        status: 422,
      });
    }
    const { changeForms, content, pages } = this.tools;
    try {
      await content.templates.create(changeForms.readRequest(form, view.page, view.member), {
        ...details,
        isTold: true,
      });
    } catch (error) {
      return this.showSetback(error, view, details);
    }
    return pages.toRedirect(path, { done: 'created' });
  }

  /** Saves the template; or shows the form again with what does not fit. */
  private async save(
    form: FormData,
    view: IComponentScreenView,
    template: ITemplate,
  ): Promise<Response> {
    const details = readTemplateDetails(form, view.components, template.kind);
    const errors = checkTemplateTexts(details);
    if (errors.size > 0) {
      const edit = this.content.renderEdit(view, template, details, errors);
      const content = safeHtml`<div class="stack">${edit}${this.content.renderDelete(view, template)}</div>`;
      return this.toResponse(view, { content, status: 422 }, template);
    }
    const { changeForms, content, pages } = this.tools;
    const { name, title, body, state, componentIds } = details;
    try {
      await content.templates.change(
        changeForms.readRequest(form, view.page, view.member),
        template.id,
        { name, title, body, state, componentIds },
      );
    } catch (error) {
      return this.showSetback(error, view, details);
    }
    return pages.toRedirect(path, { done: 'saved' });
  }

  /** Deletes the template. */
  private async delete(
    form: FormData,
    view: IComponentScreenView,
    template: ITemplate,
  ): Promise<Response> {
    const { changeForms, content, pages } = this.tools;
    try {
      await content.templates.delete(
        changeForms.readRequest(form, view.page, view.member),
        template.id,
      );
    } catch (error) {
      return this.showSetback(error, view, this.content.toDetails(template));
    }
    return pages.toRedirect(path, { done: 'deleted' });
  }

  /** @returns what stands above the list when a change was not made: why, and the list as it is now. */
  private async showSetback(
    error: unknown,
    { member }: IComponentScreenView,
    details: ITemplateDetails,
  ): Promise<Response> {
    const { setbacks, views, content: changes } = this.tools;
    const { title, text } = await setbacks.describe(error, details.name, member);
    const view = await views.readView(member);
    const templates = await changes.templates.list(view.page.id);
    const message = renderMessage({ tone: 'ask', title, text });
    const content = this.content.renderList(view, templates);
    return this.toResponse(view, { content, message, status: 409 });
  }

  /** @returns what the last action did; nothing for an address somebody made up. */
  private renderDone(done: string | null): SafeHtml | string {
    const words = new Map<string, readonly [string, string]>(Object.entries(doneWords));
    const [title, text] = words.get(done ?? '') ?? [];
    return title === undefined || text === undefined
      ? ''
      : renderMessage({ tone: 'done', title, text });
  }

  private toResponse(
    view: IComponentScreenView,
    { content, message = '', status = 200 }: IScreenBody,
    template: ITemplate | null = null,
  ): Response {
    const back = { path, label: templateWords.title };
    const screen = {
      ...(template === null ? {} : { back }),
      title: template?.name ?? templateWords.title,
      menuPath: path,
      member: view.member,
      actions: null,
      message,
      content,
    };
    return this.tools.pages.toResponse(view.page, screen, status);
  }
}
