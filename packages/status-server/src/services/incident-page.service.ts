import { type IIncident, IncidentState, type IStatusContentServices } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { type IncidentDeed, incidentWords } from '../constants/incident-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IAdminScreen } from '../interfaces/i-admin-screen.js';
import type { IIncidentAnswer } from '../interfaces/i-incident-answer.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { IPersonZone } from '../interfaces/i-person-zone.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import type { AdminPageService } from './admin-page.service.js';
import { renderHeadNote, renderIncidentState, toIncidentPath } from './incident-facts.function.js';
import { resolvePersonZone } from './person-zone.function.js';
import { toPostmortemPath } from './postmortem-panel.function.js';
import { isRoleEnough } from './route-permission.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const menuPath = '/incidents';

/** Reads what the screens of the incidents draw from, and answers with them (F50, design appendix §D, screens 2 and 3). */
export class IncidentPageService {
  /**
   * @param pages - reads the status page, and frames the screens.
   * @param content - reads the components.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly pages: AdminPageService,
    private readonly content: IStatusContentServices,
    private readonly clock: IClock,
  ) {}

  /**
   * Reads the page as it is now. Read it before the incident, so that its revision is never newer than what is shown.
   *
   * @param request - the request, which tells the person's zone.
   * @param member - who looks.
   * @returns the view.
   * @throws {RequestRefusedException} 404 before there is a status page.
   */
  async readView(request: Request, member: ISignedInMember): Promise<IIncidentScreenView> {
    const page = await this.pages.requirePage();
    return this.buildView(page, member, resolvePersonZone(request, page.timeZone));
  }

  /**
   * Reads the page again after a change that was not made.
   *
   * @param view - the page as it was, and the person's zone.
   * @returns the page as it is now, for the same person in the same zone.
   */
  async refreshView({ member, zone }: IIncidentScreenView): Promise<IIncidentScreenView> {
    return this.buildView(await this.pages.requirePage(), member, zone);
  }

  private async buildView(
    page: IIncidentScreenView['page'],
    member: ISignedInMember,
    zone: IPersonZone,
  ): Promise<IIncidentScreenView> {
    return {
      page,
      member,
      zone,
      isEditor: isRoleEnough(member.role, MemberRole.editor),
      components: await this.content.components.listWithArchived(page.id),
      nowMs: this.clock.now().getTime(),
    };
  }

  /**
   * Reads the incident an address names.
   *
   * @param view - the page.
   * @param id - the id, as the caller wrote it.
   * @returns the incident.
   * @throws {RequestRefusedException} 404 when there is none.
   */
  async requireIncident({ page }: IIncidentScreenView, id: string): Promise<IIncident> {
    const incident = await this.content.incidents.read(page.id, id);
    if (incident === null) {
      throw new RequestRefusedException(404);
    }
    return incident;
  }

  /**
   * Answers with a screen that is not about one incident.
   *
   * @param view - who looks, and the page.
   * @param screen - what differs from the other screens.
   * @param status - the HTTP status.
   * @returns the answer.
   */
  toResponse(
    { page, member }: IIncidentScreenView,
    screen: Omit<IAdminScreen, 'brand' | 'publicUrl' | 'menuPath' | 'member'>,
    status = 200,
  ): Response {
    return this.pages.toResponse(page, { ...screen, menuPath, member }, status);
  }

  /**
   * Answers with the screen of one incident.
   *
   * @param view - who looks, and the page.
   * @param incident - the incident.
   * @param answer - what stands under its name.
   * @returns the answer.
   */
  async toIncidentResponse(
    view: IIncidentScreenView,
    incident: IIncident,
    { content, message, status }: IIncidentAnswer,
  ): Promise<Response> {
    const screen = {
      title: incident.name,
      back: { path: menuPath, label: incidentWords.list.title },
      state: renderIncidentState(incident),
      note: renderHeadNote(view, incident),
      actions: await this.renderActions(view, incident),
      content,
      ...(message === undefined ? {} : { message }),
    };
    return this.toResponse(view, screen, status);
  }

  /**
   * Answers a form that did its work.
   *
   * @param path - the screen to go on with.
   * @param done - what was done, a word of `incidentWords.done`.
   * @returns the answer: the browser goes on with a GET.
   */
  toRedirect(path: string, done: IncidentDeed): Response {
    return this.pages.toRedirect(path, { done });
  }

  /**
   * @returns the ways to open an incident again that is over, and to write its postmortem while it has none. Both need a text
   *   first, so they lead to the form.
   */
  private async renderActions(
    { isEditor, page }: IIncidentScreenView,
    incident: IIncident,
  ): Promise<SafeHtml | null> {
    if (!isEditor || incident.state !== IncidentState.resolved) return null;
    const postmortem = await this.content.postmortems.read(page.id, incident.id);
    const write =
      postmortem === null
        ? safeHtml`<a class="button button-secondary" href="${toPostmortemPath(incident)}">${incidentWords.postmortem.write}</a>`
        : '';
    return safeHtml`<a class="button button-secondary" href="${toIncidentPath(incident)}?edit=reopen">${incidentWords.head.reopen}</a>${write}`;
  }
}
