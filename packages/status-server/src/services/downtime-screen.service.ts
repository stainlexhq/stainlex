import { downtimeWords } from '../constants/downtime-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IDowntimeFormServices } from '../interfaces/i-downtime-form-services.js';
import type { IDowntimeRequest } from '../interfaces/i-downtime-request.js';
import type { IDowntimeScreenTools } from '../interfaces/i-downtime-screen-tools.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import { renderDowntimeDone } from './downtime-page.service.js';
import { type DowntimeTapService, finishAndReport } from './downtime-tap.service.js';
import { readDowntimeForm } from './downtime-values.function.js';
import { renderSetback } from './incident-form-state.function.js';
import { readIncidentForm } from './incident-values.function.js';
import { readFormZone, renderZoneMarker } from './person-zone.function.js';
import { safeHtml } from './safe-html.function.js';
import { readText } from './sent-form.function.js';

/** The screen of one downtime (F50, design appendix §D, screen 5). */
export class DowntimeScreenService {
  /**
   * @param tools - what the downtime screens work with.
   * @param taps - does what a button of one press says.
   * @param formServices - answer its forms.
   */
  constructor(
    private readonly tools: IDowntimeScreenTools,
    private readonly taps: DowntimeTapService,
    private readonly formServices: IDowntimeFormServices,
  ) {}

  /** @returns the lines for the route table. */
  buildRoutes(): readonly Route[] {
    const access = { path: '/downtime/<id>', scope: RouteScope.session } as const;
    return [
      {
        ...access,
        method: 'GET',
        role: MemberRole.viewer,
        limit: RouteLimit.read,
        handle: (request, context) => this.show(request, context),
      },
      {
        ...access,
        method: 'POST',
        role: MemberRole.editor,
        limit: RouteLimit.write,
        isRecentSignInNeeded: false,
        handle: (request, context) => this.change(request, context),
      },
    ];
  }

  private async show(
    request: Request,
    { member, parameters }: IMemberRouteContext,
  ): Promise<Response> {
    const { pages, contents } = this.tools;
    const view = await pages.readView(request, member);
    const downtime = await pages.requireDowntime(view, parameters.get('id') ?? '');
    const edit = new URL(request.url).searchParams.get('edit');
    if (edit === 'details' && view.isEditor) {
      return this.formServices.changes.show(view, downtime);
    }
    return pages.toDowntimeResponse(view, downtime, {
      content: safeHtml`${renderZoneMarker()}${await contents.renderDowntime(view, downtime)}`,
      message: renderDowntimeDone(
        request,
        view,
        downtime,
        await this.tools.tells.describeTold(view.page.id, downtime),
      ),
    });
  }

  private async change(
    request: Request,
    { member, parameters }: IMemberRouteContext,
  ): Promise<Response> {
    const form = await request.formData();
    const pageView = await this.tools.pages.readView(request, member);
    const view = { ...pageView, zone: readFormZone(form, pageView.zone) };
    const id = parameters.get('id') ?? '';
    const downtime = await this.tools.content.downtimes.read(view.page.id, id);
    if (downtime === null) {
      return this.answerGone(form, view);
    }
    switch (readText(form, 'action')) {
      case 'change':
        return this.formServices.changes.save({ form, view, downtime });
      case 'update':
        return this.formServices.updates.post({ form, view, downtime });
      default:
        return this.tap({ form, view, downtime });
    }
  }

  /** Answers a form whose downtime is not there any more: what the person wrote is offered as new downtime. */
  private answerGone(form: FormData, view: IDowntimeScreenView): Promise<Response> {
    const { additions } = this.formServices;
    if (readText(form, 'action') === 'change') {
      return additions.offerAgain(view, readDowntimeForm(form, view.components).values);
    }
    const { values, seen } = readIncidentForm(form);
    if (values.message === '') {
      throw new RequestRefusedException(404);
    }
    return additions.offerAgain(view, { name: seen.name, message: values.message });
  }

  /** Does what a button of one press says; or shows the downtime as it is now, when something else came first. */
  private async tap(request: IDowntimeRequest): Promise<Response> {
    const { pages, contents, setbacks } = this.tools;
    const { view, downtime } = request;
    try {
      const deed = await this.taps.apply(request);
      if (deed !== null) {
        return readText(request.form, 'action') === finishAndReport
          ? pages.toReport()
          : pages.toRedirect(downtime, deed);
      }
    } catch (error) {
      const setback = await setbacks.describe(error, view.member, false);
      const viewNow = await pages.refreshView(view);
      const present = await pages.requireDowntime(viewNow, downtime.id);
      return pages.toDowntimeResponse(viewNow, present, {
        content: await contents.renderDowntime(viewNow, present),
        message: renderSetback(setback),
        status: 409,
      });
    }
    const { outdatedTitle: title, outdatedText: text } = downtimeWords.taps;
    return pages.toDowntimeResponse(view, downtime, {
      content: await contents.renderDowntime(view, downtime),
      message: renderSetback({ title, text, errors: new Map() }),
      status: 409,
    });
  }
}
