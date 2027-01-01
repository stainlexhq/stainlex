import type { ILinkedPage } from '@stainlex/status';

import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { linkedLogoUploadLimits } from '../constants/settings-limits.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { ILinkedPageReading } from '../interfaces/i-linked-page-reading.js';
import type {
  ILinkedPageScreenTools,
  ILinkedPageScreenView,
} from '../interfaces/i-linked-page-screen.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { IScreenBody } from '../interfaces/i-screen-body.js';
import { renderMessage } from './admin-message.function.js';
import { createScreenRoutes } from './component-routes.function.js';
import type { LinkedPageContentService } from './linked-page-content.service.js';
import {
  linkedPageListPath,
  renderShownState,
  resolveShown,
  toLinkedPagePath,
} from './linked-page-facts.function.js';
import type { LinkedPageFormService } from './linked-page-form.service.js';
import type { LinkedPageViewService } from './linked-page-view.service.js';
import { readText } from './sent-form.function.js';

const { list: listWords, one: words } = linkedPageWords;

/** The parts of the screen of one line. */
interface ILinkedPageScreenParts {
  /** Draws it. */
  content: LinkedPageContentService;
  /** Reads its form. */
  fieldForms: LinkedPageFormService;
}

/** The screen of one listed status page (F50, hub design H3.4, screen 13): its fields, what was read, and its removal. */
export class LinkedPageScreenService {
  /**
   * @param tools - what the screens of the status hub work with.
   * @param views - reads the list.
   * @param parts - draws the screen, and reads its form.
   */
  constructor(
    private readonly tools: ILinkedPageScreenTools,
    private readonly views: LinkedPageViewService,
    private readonly parts: ILinkedPageScreenParts,
  ) {}

  /** @returns the lines for the route table. */
  buildRoutes(): readonly Route[] {
    return createScreenRoutes(
      `${linkedPageListPath}/<id>`,
      (request, context) => this.show(request, context),
      (request, context) => this.change(request, context),
      { uploadLimits: linkedLogoUploadLimits },
    );
  }

  private async show(
    request: Request,
    { member, parameters }: IMemberRouteContext,
  ): Promise<Response> {
    const view = await this.views.readView(request, member);
    const line = this.views.requireLine(view, parameters.get('id'));
    const isSaved = new URL(request.url).searchParams.get('done') === 'saved';
    const { saved: title, soon: text } = listWords;
    return this.toResponse(view, line, {
      content: view.isEditor
        ? this.parts.content.renderForms(view, line)
        : this.parts.content.renderReadOnly(view, line),
      message: isSaved ? renderMessage({ tone: 'done', title, text }) : '',
    });
  }

  private async change(
    request: Request,
    { member, parameters }: IMemberRouteContext,
  ): Promise<Response> {
    const form = await request.formData();
    const view = await this.views.readView(request, member);
    const line = this.views.requireLine(view, parameters.get('id'));
    switch (readText(form, 'action')) {
      case 'save':
        return this.save(request, form, view, line);
      case 'remove':
        return this.remove(request, form, view, line);
      default:
        throw new RequestRefusedException(400);
    }
  }

  /** Saves the line; or shows the form again with what does not fit, or with both versions. */
  private async save(
    request: Request,
    form: FormData,
    view: ILinkedPageScreenView,
    line: ILinkedPage,
  ): Promise<Response> {
    const { changeForms, content, pages } = this.tools;
    const change = changeForms.readRequest(form, view.page, view.member);
    const reading = await this.parts.fieldForms.readForm(form, view, line);
    if (reading.errors.size > 0) return this.showErrors(view, line, reading);
    try {
      await content.linkedPages.change(change, line.id, reading.fields);
    } catch (error) {
      return this.showUnsaved(error, request, line, { reading, member: view.member });
    }
    return pages.toRedirect(toLinkedPagePath(line), { done: 'saved' });
  }

  private showErrors(
    view: ILinkedPageScreenView,
    line: ILinkedPage,
    reading: ILinkedPageReading,
  ): Response {
    const content = this.parts.content.renderForms(view, line, reading);
    return this.toResponse(view, line, { content, status: 422 });
  }

  /** @returns the form with the field that the list refuses, or both versions, beside the line as it is now. */
  private async showUnsaved(
    error: unknown,
    request: Request,
    { id, name }: ILinkedPage,
    {
      member,
      reading,
    }: Pick<ILinkedPageScreenView, 'member'> & Record<'reading', ILinkedPageReading>,
  ): Promise<Response> {
    const errors = this.parts.fieldForms.readRefusal(error);
    const setback =
      errors.size > 0 ? null : await this.tools.setbacks.describe(error, name, member);
    const view = await this.views.readView(request, member);
    const line = this.views.requireLine(view, id);
    if (setback === null) return this.showErrors(view, line, { ...reading, errors });
    const content = this.parts.content.renderBothVersions(view, line, reading, setback);
    return this.toResponse(view, line, { content, status: 409 });
  }

  /** Removes the line; or asks once more, when somebody changed it meanwhile. */
  private async remove(
    request: Request,
    form: FormData,
    { member, page }: ILinkedPageScreenView,
    { id, name }: ILinkedPage,
  ): Promise<Response> {
    const { changeForms, content, pages, setbacks } = this.tools;
    try {
      await content.linkedPages.remove(changeForms.readRequest(form, page, member), id);
    } catch (error) {
      const { title } = await setbacks.describe(error, name, member);
      const view = await this.views.readView(request, member);
      const line = this.views.requireLine(view, id);
      return this.toResponse(view, line, {
        content: this.parts.content.renderRemoval(view, line, true),
        message: renderMessage({ tone: 'ask', title, text: words.notRemoved }),
        status: 409,
      });
    }
    return pages.toRedirect(linkedPageListPath, { done: 'removed' });
  }

  private toResponse(
    view: ILinkedPageScreenView,
    line: ILinkedPage,
    { content, message = '', status = 200 }: IScreenBody,
  ): Response {
    const screen = {
      title: line.name,
      back: { path: linkedPageListPath, label: listWords.title },
      menuPath: linkedPageListPath,
      member: view.member,
      state: renderShownState(resolveShown(view, line)),
      actions: null,
      ...{ message, content },
    };
    return this.tools.pages.toResponse(view.page, screen, status);
  }
}
