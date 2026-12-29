import {
  ConflictDecision,
  describeFileDeed,
  type IConflictThing,
  type IEmergencyConflict,
} from '@stainlex/status';

import { conflictWords as words } from '../constants/conflict-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IAdminPage } from '../interfaces/i-admin-page.js';
import type { IChangeLogView } from '../interfaces/i-change-log-view.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import { isRoleEnough } from './route-permission.function.js';
import { renderIcon } from './admin-icon.function.js';
import { renderTexts } from './change-old-text.function.js';
import { describeConflict } from './conflict-title.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { requireText } from './sent-form.function.js';

const path = '/log';

const { addedByHand, discard } = ConflictDecision;

/** The part of the change log's screen with the changes that did not fit (F50, design part 1 §5.4, appendix §D, screen 9). */
export class ConflictScreenService {
  /** @param parts - what the screen reads and changes. */
  constructor(
    private readonly parts: Pick<IHomeScreenParts, 'pages' | 'content' | 'forms' | 'changeForms'>,
  ) {}

  /** @returns the line for the route table: what a person decides. */
  buildRoutes(): readonly Route[] {
    return [
      {
        method: 'POST',
        path,
        role: MemberRole.editor,
        limit: RouteLimit.write,
        scope: RouteScope.session,
        isRecentSignInNeeded: false,
        handle: (request, context) => this.decide(request, context),
      },
    ];
  }

  /**
   * Draws a panel for each change that waits.
   *
   * @param view - who looks, and what the ids are called. Only an editor gets the buttons.
   * @param page - the page, for the forms.
   * @returns the panels; nothing when none waits.
   */
  async renderConflicts(view: IChangeLogView, page: IAdminPage): Promise<SafeHtml | string> {
    const conflicts = await this.parts.content.emergencyConflicts.list();
    return conflicts.length === 0
      ? ''
      : safeHtml`<div class="stack" id="conflicts">
${conflicts.map((conflict) => this.renderConflict(view, page, conflict))}</div>`;
  }

  private renderConflict(
    view: IChangeLogView,
    page: IAdminPage,
    conflict: IEmergencyConflict,
  ): SafeHtml {
    const { isOnPage, reason, thing } = conflict;
    const place = isOnPage ? words.onPage : words.notOnPage;
    const link = thing === null ? '' : safeHtml` <a href="${toThingPath(thing)}">${words.open}</a>`;
    const isEditor = isRoleEnough(view.member.role, MemberRole.editor);
    return safeHtml`<section class="panel"><div class="panel-header"><h2 class="panel-title">${describeConflict(conflict)}</h2><span class="small muted">${words.state}</span></div>
<div class="panel-body small"><p>${words.reason(reason)}</p><p>${place}${link}</p><p class="muted">${describeTime(conflict, view)}</p>${renderContent(conflict, view)}${isEditor ? safeHtml`<p>${words.help}</p>` : ''}</div>
${isEditor ? this.renderButtons(view, page, conflict) : ''}</section>
`;
  }

  /** @returns the two answers. Each is a change of its own. */
  private renderButtons(
    { member }: IChangeLogView,
    page: IAdminPage,
    { id }: IEmergencyConflict,
  ): SafeHtml {
    const { changeForms, forms } = this.parts;
    const fields = changeForms.createFields(page, { fileId: id });
    return safeHtml`<form class="panel-footer actions" method="post" action="${path}">${forms.renderToken(member)}${forms.renderHiddenFields(fields)}<button class="button button-secondary" name="decision" value="${addedByHand}">${words.decisions.addedByHand}</button><button class="button button-quiet" name="decision" value="${discard}">${words.decisions.discard}</button></form>`;
  }

  /** Keeps what a person has decided, and goes back to the log. */
  private async decide(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const { changeForms, content, pages } = this.parts;
    const page = await pages.requirePage();
    const form = await request.formData();
    const decision =
      requireText(form, 'decision', /^(?:addedByHand|discard)$/) === String(discard)
        ? discard
        : addedByHand;
    const fileId = requireText(form, 'fileId', /^[\w-]{1,100}$/);
    const { change } = changeForms.readRequest(form, page, member, decision);
    await content.emergencyConflicts.decide(change, fileId, decision);
    return pages.toRedirect(path, { done: 'settled' });
  }
}

/** @returns when it was written, or when a file was found that does not say. */
function describeTime(
  { file, seenAtMs }: IEmergencyConflict,
  { nowMs, zone }: IChangeLogView,
): string {
  return file === null
    ? words.seen(formatClockBeside(seenAtMs, nowMs, zone.zoneId))
    : words.written(formatClockBeside(Date.parse(file.at), nowMs, zone.zoneId));
}

/** @returns all that a change says, so that a person can do it by hand. */
function renderContent(
  { file, text }: IEmergencyConflict,
  view: IChangeLogView,
): SafeHtml | string {
  if (file === null) {
    const start = text.slice(0, 500);
    return safeHtml`<details class="old-text"><summary>${renderIcon('chevron')}${words.whatItSays}</summary><p class="preview">${start}</p></details>`;
  }
  const { target, writtenTexts } = describeFileDeed(file);
  return renderTexts(words.whatItSays, target.kind, writtenTexts, view);
}

/** @returns the screen of what a change was about. */
function toThingPath({ id, kind }: IConflictThing): string {
  const folders = { incident: 'incidents', maintenance: 'downtime', component: 'components' };
  return `/${folders[kind]}/${id}`;
}
