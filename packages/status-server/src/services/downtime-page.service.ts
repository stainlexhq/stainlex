import type { IDowntime, IStatusContentServices } from '@stainlex/status';

import { type DowntimeDeed, downtimeWords } from '../constants/downtime-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IAdminScreen } from '../interfaces/i-admin-screen.js';
import type { IDowntimeAnswer } from '../interfaces/i-downtime-answer.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { renderMessage } from './admin-message.function.js';
import type { AdminPageService } from './admin-page.service.js';
import {
  renderDowntimeState,
  toDowntimePath,
  toNewDraftName,
  toUpdateDraftName,
} from './downtime-facts.function.js';
import type { DowntimeHeadService } from './downtime-head.service.js';
import type { IncidentPageService } from './incident-page.service.js';
import { resolvePersonZone } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const menuPath = '/downtime';

/** Reads what the downtime screens draw from, and answers with them (F50, design appendix §D, screens 4 and 5). */
export class DowntimePageService {
  /**
   * @param pages - frames the screens.
   * @param views - reads the page and its components.
   * @param content - reads the downtime.
   * @param heads - draws what stands under the name of a downtime, and the buttons beside it.
   */
  constructor(
    private readonly pages: AdminPageService,
    private readonly views: Pick<IncidentPageService, 'readView'>,
    private readonly content: IStatusContentServices,
    private readonly heads: DowntimeHeadService,
  ) {}

  /**
   * Reads the page as it is now. Read it before the downtime, so that its revision is never newer than what is shown.
   *
   * @param request - the request, which tells the person's zone.
   * @param member - who looks.
   * @returns the view.
   * @throws {RequestRefusedException} 404 before there is a status page.
   */
  async readView(request: Request, member: ISignedInMember): Promise<IDowntimeScreenView> {
    const view = await this.views.readView(member);
    return { ...view, zone: resolvePersonZone(request, view.page.timeZone) };
  }

  /**
   * Reads the page again after a change that was not made.
   *
   * @param view - the page as it was, and the person's zone.
   * @returns the page as it is now, for the same person in the same zone.
   */
  async refreshView({ member, zone }: IDowntimeScreenView): Promise<IDowntimeScreenView> {
    return { ...(await this.views.readView(member)), zone };
  }

  /**
   * Reads the downtime an address names.
   *
   * @param view - the page.
   * @param id - the id, as the caller wrote it.
   * @returns the downtime.
   * @throws {RequestRefusedException} 404 when there is none.
   */
  async requireDowntime({ page }: IDowntimeScreenView, id: string): Promise<IDowntime> {
    const downtime = await this.content.downtimes.read(page.id, id);
    if (downtime === null) {
      throw new RequestRefusedException(404);
    }
    return downtime;
  }

  /**
   * Answers with a screen that is not about one downtime.
   *
   * @param view - who looks, and the page.
   * @param screen - what differs from the other screens.
   * @param status - the HTTP status.
   * @returns the answer.
   */
  toResponse(
    { page, member }: IDowntimeScreenView,
    screen: Omit<IAdminScreen, 'brand' | 'publicUrl' | 'menuPath' | 'member'>,
    status = 200,
  ): Response {
    return this.pages.toResponse(page, { ...screen, menuPath, member }, status);
  }

  /**
   * Answers with the screen of one downtime.
   *
   * @param view - who looks, in which zone, and the page.
   * @param downtime - the downtime.
   * @param answer - what stands under its name.
   * @returns the answer.
   */
  toDowntimeResponse(
    view: IDowntimeScreenView,
    downtime: IDowntime,
    { content, message, status }: IDowntimeAnswer,
  ): Response {
    const screen = {
      title: downtime.name,
      back: { path: menuPath, label: downtimeWords.list.title },
      state: renderDowntimeState(downtime.state),
      note: this.heads.renderNote(view, downtime),
      actions: this.heads.renderActions(view, downtime),
      content,
      ...(message === undefined ? {} : { message }),
    };
    return this.toResponse(view, screen, status);
  }

  /** @returns the answer to somebody who finished downtime to report a problem instead: the form for that. */
  toReport(): Response {
    return new Response(null, { status: 303, headers: { Location: '/incidents/new' } });
  }

  /** @returns the answer to a form that did its work: the browser goes on with a GET. */
  toRedirect(downtime: Pick<IDowntime, 'id'>, done: DowntimeDeed): Response {
    return this.pages.toRedirect(toDowntimePath(downtime), { done });
  }
}

/** The deeds after which the script forgets what it kept of a form. */
const draftNames: ReadonlyMap<string, typeof toUpdateDraftName> = new Map([
  ['scheduled', toNewDraftName],
  ['running', toNewDraftName],
  ['posted', toUpdateDraftName],
]);

/**
 * Says what the last action did.
 *
 * @param request - the request, whose address names it.
 * @param view - who looks.
 * @param downtime - the downtime.
 * @returns the message; nothing for an address somebody made up. After a form was sent, the script forgets what it kept.
 */
export function renderDowntimeDone(
  request: Request,
  view: IDowntimeScreenView,
  downtime: IDowntime,
): SafeHtml {
  const done = new URL(request.url).searchParams.get('done') ?? '';
  const words = new Map<string, readonly [string, string]>(Object.entries(downtimeWords.done));
  const [title, text] = words.get(done) ?? [];
  if (title === undefined || text === undefined) {
    return safeHtml``;
  }
  const draftName = draftNames.get(done)?.(view, downtime);
  const sent =
    draftName === undefined ? '' : safeHtml`<template data-draft-done="${draftName}"></template>`;
  return safeHtml`${renderMessage({ tone: 'done', title, text })}${sent}`;
}
