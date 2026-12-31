import { EventKind } from '@stainlex/status';

import { homeWords } from '../constants/home-words.constant.js';
import { tellWords } from '../browser/tell-words.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { IHomeView } from '../interfaces/i-home-view.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { IUntoldUpdate, IUntoldUpdates } from '../interfaces/i-untold-updates.js';
import { renderMessage } from './admin-message.function.js';
import { toDowntimePath } from './downtime-facts.function.js';
import { renderPanel, toIncidentPath } from './incident-facts.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { readList, readText } from './sent-form.function.js';
import { listNewest, type UntoldUpdatesService } from './untold-updates.service.js';

const path = '/untold';
const { untold: words } = tellWords;

/** Asks on Home whether people are to be told of what was published without the admin (F50, design part 1 §5.4). */
export class HomeUntoldService {
  /**
   * @param parts - what Home is built from.
   * @param untold - finds the updates, and has people told.
   */
  constructor(
    private readonly parts: Pick<IHomeScreenParts, 'changeForms' | 'clock' | 'forms' | 'pages'>,
    private readonly untold: UntoldUpdatesService,
  ) {}

  /** @returns the line for the route table. */
  buildRoutes(): readonly Route[] {
    const access = { path, role: MemberRole.editor, scope: RouteScope.session } as const;
    return [
      {
        ...access,
        method: 'POST',
        limit: RouteLimit.write,
        isRecentSignInNeeded: false,
        handle: (request, context) => this.decide(request, context),
      },
    ];
  }

  /**
   * Draws the question.
   *
   * @param view - who looks, and the page. A reader sees that nobody was told, and cannot decide.
   * @returns the panel; nothing when there is nothing to decide.
   */
  async renderUntold(view: IHomeView): Promise<SafeHtml | string> {
    const found = await this.untold.findUntold(view.page.id, view.nowMs);
    if (found === null) return '';
    const { updates } = found;
    const events = listNewest(updates);
    const rows = events.map((newest) => renderEvent(view, newest, updates));
    const isTold = updates.some(({ isNews }) => isNews) && found.peopleCount > 0;
    const isSeveral = events.length < updates.length && isTold;
    const text = `${words.text}${isSeveral ? ` ${words.newestOnly}` : ''}`;
    return renderPanel(
      words.title(updates.length),
      safeHtml`<div class="panel-body small">${text}</div><ul class="rows">${rows}</ul>${view.isEditor ? this.renderButtons(view, found, isTold) : ''}`,
    );
  }

  /**
   * Says what was decided last.
   *
   * @param request - the request, whose address names it.
   * @returns the message; nothing for another address.
   */
  renderDone({ url }: Request): SafeHtml | string {
    const done = new URL(url).searchParams.get('done') ?? '';
    const { left, told } = homeWords.untoldDone;
    if (done === 'told') return renderMessage({ tone: 'done', ...told });
    return done === 'left' ? renderMessage({ tone: 'done', ...left }) : '';
  }

  private renderButtons(
    { member, page }: IHomeView,
    { peopleCount, updates }: IUntoldUpdates,
    isTold: boolean,
  ): SafeHtml {
    const { changeForms, forms } = this.parts;
    const fields = changeForms.createFields(page, {
      updateIds: updates.map(({ id }) => id).join(' '),
    });
    const tell = isTold
      ? safeHtml`<button class="button button-secondary" name="action" value="tell">${words.tell(peopleCount)}</button>`
      : '';
    return safeHtml`<form class="panel-footer actions" method="post" action="${path}" autocomplete="off">${forms.renderToken(member)}${forms.renderHiddenFields(fields)}${tell}<button class="button button-quiet" name="action" value="leave">${isTold ? words.leave : words.leaveOnly}</button></form>`;
  }

  /** Does what the pressed button says, and goes back to Home. A second press does nothing more. */
  private async decide(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const { changeForms, clock, pages } = this.parts;
    const form = await request.formData();
    const page = await pages.requirePage();
    const updateIds = readList(form, 'updateIds');
    if (readText(form, 'action') !== 'tell') {
      await this.untold.leave(updateIds);
      return pages.toRedirect('/', { done: 'left' });
    }
    const contentRequest = changeForms.readRequest(form, page, member);
    const toldCount = await this.untold.tell(contentRequest, clock.now().getTime(), updateIds);
    return pages.toRedirect('/', { done: toldCount === 0 ? 'left' : 'told' });
  }
}

/** @returns an incident or a downtime with its updates of which nobody was told, and why nobody can be told any more. */
function renderEvent(
  { nowMs, zone }: IHomeView,
  { eventId: id, eventKind, eventName, isNews }: IUntoldUpdate,
  updates: readonly IUntoldUpdate[],
): SafeHtml {
  const address =
    eventKind === EventKind.maintenance ? toDowntimePath({ id }) : toIncidentPath({ id });
  const times = updates
    .filter(({ eventId }) => eventId === id)
    .map(({ displayAt }) => formatClockBeside(displayAt, nowMs, zone.zoneId))
    .toReversed();
  const hindrance = isNews ? '' : ` ${words.newerSent}`;
  return safeHtml`<li><div><a class="row-title" href="${address}">${eventName}</a><p>${times.join(', ')}.${hindrance}</p></div></li>
`;
}
