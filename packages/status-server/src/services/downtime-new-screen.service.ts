import {
  buildUsualMessage,
  type IDowntimeOpening,
  IncidentState,
  TemplateKind,
} from '@stainlex/status';

import { downtimeWords } from '../constants/downtime-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IDowntimeCheck } from '../interfaces/i-downtime-check.js';
import type { IDowntimeFormState } from '../interfaces/i-downtime-form-state.js';
import type { IDowntimeScreenTools } from '../interfaces/i-downtime-screen-tools.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import type { IDowntimeValues } from '../interfaces/i-downtime-values.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { ISentDowntimeForm } from '../interfaces/i-sent-downtime-form.js';
import {
  readChangeId,
  renderHeldDowntime,
  repeatDowntimeForm,
} from './downtime-form-state.function.js';
import { createValues, listChosenNames, readDowntimeForm } from './downtime-values.function.js';
import { renderSetback } from './incident-form-state.function.js';
import { renderDraftNote } from './form-draft.function.js';
import { readFormZone } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { offerTemplates } from './template-offer.function.js';

const path = '/downtime/new';

/** The screen that adds downtime (F50, design appendix §D, screen 4): a title, its components and a start are enough. */
export class DowntimeNewScreenService {
  /** @param tools - what the downtime screens work with. */
  constructor(private readonly tools: IDowntimeScreenTools) {}

  /** @returns the lines for the route table. Only somebody who may schedule gets the form. */
  buildRoutes(): readonly Route[] {
    const access = { path, role: MemberRole.editor, scope: RouteScope.session } as const;
    return [
      {
        ...access,
        method: 'GET',
        limit: RouteLimit.read,
        handle: async (request, { member }): Promise<Response> => {
          const view = await this.tools.pages.readView(request, member);
          const { picker, filling } = await offerTemplates(
            this.tools.content.templates,
            request,
            view.page.id,
            TemplateKind.downtime,
          );
          const suggested = this.suggestValues(view);
          const values =
            filling === null
              ? suggested
              : {
                  ...suggested,
                  ...{ name: filling.title, message: filling.body },
                  parts: filling.componentIds.join(' '),
                  isTelling: filling.isTold ? 'on' : '',
                };
          const state = await this.startForm(view, values);
          return this.toResponse(view, { ...state, isFresh: filling === null }, picker);
        },
      },
      {
        ...access,
        method: 'POST',
        limit: RouteLimit.write,
        isRecentSignInNeeded: false,
        handle: (request, context) => this.schedule(request, context),
      },
    ];
  }

  /**
   * Offers what somebody wrote about a downtime that was deleted meanwhile, as new downtime.
   *
   * @param view - who wrote it, and the page.
   * @param kept - what is left of it.
   * @returns the screen.
   */
  async offerAgain(view: IDowntimeScreenView, kept: Partial<IDowntimeValues>): Promise<Response> {
    const { deleted: title, deletedText: text } = downtimeWords.add;
    const state = await this.startForm(view, { ...this.suggestValues(view), ...kept });
    return this.toResponse(view, state, renderSetback({ title, text, errors: new Map() }), 409);
  }

  private suggestValues({ components, nowMs, zone }: IDowntimeScreenView): IDowntimeValues {
    return createValues(components, this.tools.windows.suggestWindow(nowMs, zone.zoneId));
  }

  private async startForm(
    view: IDowntimeScreenView,
    values: IDowntimeValues,
  ): Promise<IDowntimeFormState> {
    const check = await this.tools.checks.describeValues(view, values, null);
    return {
      ...{ downtime: null, values, seen: values, check },
      ...{ seenRevision: view.page.revision, isConflict: false, isFresh: false },
    };
  }

  /** Puts the downtime on the page; or shows the form again with what is wrong, or with what the person is asked. */
  private async schedule(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const form = await request.formData();
    const { pages, checks, content } = this.tools;
    const pageView = await pages.readView(request, member);
    const view = { ...pageView, zone: readFormZone(form, pageView.zone) };
    const sent = readDowntimeForm(form, view.components);
    const check = await checks.checkForm(view, sent, null);
    const changeId = readChangeId(form);
    // Asked after the check: a second click can find the downtime of the first, which is no overlap but the answer.
    const isSentBefore = (await content.downtimes.read(view.page.id, changeId)) !== null;
    if (check.isHeld && !(isSentBefore && check.reading.window !== null)) {
      const state = { ...repeatDowntimeForm(form, sent, check), changeId };
      return this.toResponse(view, { ...state, downtime: null }, renderHeldDowntime(check), 422);
    }
    return this.open(form, view, sent, check);
  }

  /**
   * Opens the downtime, and goes on with its screen; or shows the form again, nothing in it lost. Its id is that
   * of the form's change, by which a second press of the same form is known.
   */
  private async open(
    form: FormData,
    view: IDowntimeScreenView,
    sent: ISentDowntimeForm,
    check: IDowntimeCheck,
  ): Promise<Response> {
    const { pages, content, changeForms, setbacks, tells } = this.tools;
    try {
      const isTellingWanted = await tells.resolveWanted(sent.values.isTelling !== '');
      const { target } = await content.downtimes.open(
        changeForms.readRequest(form, view.page, view.member),
        { ...toOpening(view, sent, check), id: readChangeId(form), isTellingWanted },
      );
      return pages.toRedirect(target, sent.isRunning ? 'running' : 'scheduled');
    } catch (error) {
      const setback = await setbacks.describe(error, view.member, true);
      const viewNow = await pages.refreshView(view);
      const state = {
        ...repeatDowntimeForm(form, sent, { ...check, errors: setback.errors }),
        ...{ downtime: null, seenRevision: viewNow.page.revision },
      };
      const status = setback.errors.size > 0 ? 422 : 409;
      return this.toResponse(viewNow, state, renderSetback(setback), status);
    }
  }

  private async toResponse(
    view: IDowntimeScreenView,
    state: IDowntimeFormState,
    message: SafeHtml | string = '',
    status = 200,
  ): Promise<Response> {
    const { add } = downtimeWords;
    const kept = state.isFresh ? renderDraftNote() : '';
    const content = safeHtml`${message}${kept}${await this.tools.forms.renderForm(view, state)}`;
    return this.tools.pages.toResponse(view, { title: add.title, actions: null, content }, status);
  }
}

/** @returns the new downtime as the form describes it. An empty message is the usual one. */
function toOpening(
  { components }: IDowntimeScreenView,
  { values, isRunning }: ISentDowntimeForm,
  { reading: { window } }: IDowntimeCheck,
): IDowntimeOpening {
  const { name, message, parts, isStarting, isEnding, isReleasing } = values;
  const usual = buildUsualMessage(listChosenNames(components, values));
  return {
    name,
    message: message === '' ? usual : message,
    componentIds: parts === '' ? [] : parts.split(' '),
    scheduledFor: Date.parse(window?.start.moment ?? ''),
    scheduledUntil: Date.parse(window?.end.moment ?? ''),
    isStartAutomatic: isStarting !== '',
    isEndAutomatic: isEnding !== '',
    isReleasingComponents: isReleasing !== '',
    isReminding: values.isReminding !== '',
    isTellingStart: values.isTellingStart !== '',
    isTellingEnd: values.isTellingEnd !== '',
    ...(isRunning ? { state: IncidentState.inProgress } : {}),
  };
}
