import type { IContentRequest, PageFields } from '@stainlex/status';

import { componentWords } from '../constants/component-words.constant.js';
import { settingsUploadLimits } from '../constants/settings-limits.constant.js';
import { settingsWords } from '../constants/settings-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { IScreenBody } from '../interfaces/i-screen-body.js';
import type {
  ISettingsReading,
  ISettingsScreenTools,
  ISettingsView,
} from '../interfaces/i-settings-screen.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { renderMessage } from './admin-message.function.js';
import {
  previewButtonName,
  type SettingsContentService,
  settingsPath,
} from './settings-content.service.js';
import {
  nearestColourButtonName,
  type SettingsReadingService,
} from './settings-reading.service.js';

/** The screen on which an owner sets the page's name, logo, links and look (F50, design appendix §D, screen 8). */
export class SettingsScreenService {
  /**
   * @param tools - what the screen works with.
   * @param content - draws the screen.
   * @param readings - reads the form.
   */
  constructor(
    private readonly tools: ISettingsScreenTools,
    private readonly content: SettingsContentService,
    private readonly readings: SettingsReadingService,
  ) {}

  /** @returns the lines for the route table. */
  buildRoutes(): readonly Route[] {
    const access = {
      path: settingsPath,
      role: MemberRole.owner,
      scope: RouteScope.session,
    } as const;
    return [
      {
        ...access,
        method: 'GET',
        limit: RouteLimit.read,
        handle: (request, context) => this.show(request, context),
      },
      {
        ...access,
        method: 'POST',
        limit: RouteLimit.write,
        isRecentSignInNeeded: true,
        uploadLimits: settingsUploadLimits,
        handle: (request, context) => this.change(request, context),
      },
    ];
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const view = await this.readView(member);
    if (!member.hasRecentSignIn) {
      return this.toResponse(view, { content: await this.content.renderReadOnly(view) });
    }
    const isDone = new URL(request.url).searchParams.get('done') === 'saved';
    const message = isDone
      ? renderMessage({ tone: 'done', title: settingsWords.saved, text: componentWords.soon })
      : '';
    return this.toResponse(view, { content: await this.content.renderForms(view), message });
  }

  private async change(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const form = await request.formData();
    const view = await this.readView(member);
    const { change, seenRevision } = this.tools.changeForms.readRequest(form, view.page, member);
    // A form that comes back still says what the person saw first, so that a change in between is not lost on the way.
    const seenView = {
      ...view,
      page: { ...view.page, revision: seenRevision ?? view.page.revision },
    };
    const reading = await this.readings.readForm(form, view);
    if (reading.errors.size > 0) {
      return this.showErrors(seenView, reading);
    }
    if (form.has(previewButtonName) || form.has(nearestColourButtonName)) {
      return this.showPreview(seenView, reading);
    }
    const renewed = await this.readings.renewImages(reading.fields, view);
    return renewed.errors.size > 0
      ? this.showErrors(seenView, renewed)
      : this.save({ change, seenRevision }, member, reading.fields);
  }

  /** Saves the settings; or shows both versions when somebody else came first. */
  private async save(
    request: IContentRequest,
    member: ISignedInMember,
    fields: PageFields,
  ): Promise<Response> {
    try {
      await this.tools.settings.change(request, fields);
    } catch (error) {
      return this.showBothVersions(error, member, fields);
    }
    return this.tools.pages.toRedirect(settingsPath, { done: 'saved' });
  }

  private async showErrors(view: ISettingsView, reading: ISettingsReading): Promise<Response> {
    return this.toResponse(view, {
      content: await this.content.renderForms(view, reading),
      status: 422,
    });
  }

  private async showPreview(view: ISettingsView, reading: ISettingsReading): Promise<Response> {
    const { notSavedYetTitle: title, notSavedYetText: text } = settingsWords;
    return this.toResponse(view, {
      content: await this.content.renderForms(view, reading),
      message: renderMessage({ tone: 'ask', title, text }),
    });
  }

  /** @returns the person's own version beside the present one, which is read again because it may be newer than this request. */
  private async showBothVersions(
    error: unknown,
    member: ISignedInMember,
    fields: PageFields,
  ): Promise<Response> {
    const setback = await this.tools.setbacks.describe(error, settingsWords.subject, member);
    const view = await this.readView(member);
    const content = await this.content.renderBothVersions(view, fields, setback);
    return this.toResponse(view, { content, status: 409 });
  }

  private async readView(member: ISignedInMember): Promise<ISettingsView> {
    const page = await this.tools.pages.requirePage();
    return { page, member, fields: await this.tools.settings.read(page.id) };
  }

  private toResponse(
    { page, member }: ISettingsView,
    { content, message = '', status = 200 }: IScreenBody,
  ): Response {
    const screen = {
      title: settingsWords.title,
      menuPath: settingsPath,
      member,
      actions: null,
      message,
      content,
    };
    return this.tools.pages.toResponse(page, screen, status);
  }
}
