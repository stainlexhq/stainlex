import { IncidentState } from '@stainlex/status';

import { downtimesInList, runningStates } from '../constants/downtime-choices.constant.js';
import { downtimeWords } from '../constants/downtime-words.constant.js';
import { homeWords as words } from '../constants/home-words.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { notSetUpWords } from '../constants/refusal-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IDueDowntime } from '../interfaces/i-due-downtime.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { IHomeServices } from '../interfaces/i-home-services.js';
import type { IHomeView } from '../interfaces/i-home-view.js';
import type { IPublicationRow } from '../interfaces/i-publication-row.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { renderPanel } from './incident-facts.function.js';
import { renderMark } from './incident-preview.function.js';
import { describeZoneInSentence, renderZoneMarker } from './person-zone.function.js';
import { readPage } from './read-page.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const path = '/';

/**
 * Home, where everybody lands after signing in (F50, design part 2 §9.1, appendix §D, screen 1): what is wrong now, what
 * waits for a person, and what is planned.
 */
export class HomeScreenService {
  /**
   * @param parts - what Home reads.
   * @param services - what finds each part of it.
   */
  constructor(
    private readonly parts: IHomeScreenParts,
    private readonly services: IHomeServices,
  ) {}

  /** @returns the lines for the route table. The one form of Home itself is that of a restored page. */
  buildRoutes(): readonly Route[] {
    return [
      ...this.services.untold.buildRoutes(),
      {
        method: 'GET',
        path,
        role: MemberRole.viewer,
        limit: RouteLimit.read,
        scope: RouteScope.session,
        handle: (request, context) => this.show(request, context),
      },
      {
        method: 'POST',
        path,
        role: MemberRole.owner,
        limit: RouteLimit.write,
        scope: RouteScope.session,
        isRecentSignInNeeded: false,
        handle: (request, context) => this.services.restored.confirm(request, context),
      },
    ];
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    if ((await readPage(this.parts.reader)) === null) {
      return leadToSetUp(member);
    }
    const view = await this.readView(request, member);
    const links = safeHtml`<a class="button" href="/incidents/new">${incidentWords.report.title}</a><a class="button button-secondary" href="/downtime/new">${downtimeWords.add.title}</a>`;
    return this.parts.pages.toResponse(view.page, {
      title: words.title,
      menuPath: path,
      member,
      note: safeHtml`<p class="muted">${downtimeWords.list.zone(describeZoneInSentence(view.zone))}</p>`,
      actions: view.isEditor ? links : null,
      message: this.services.untold.renderDone(request),
      content: await this.renderContent(view),
    });
  }

  private async renderContent(view: IHomeView): Promise<SafeHtml> {
    const { restored, troubles, waiting, untold, context } = this.services;
    const [downtimes, publication] = await Promise.all([
      this.listDowntimes(view),
      this.readPublication(view),
    ]);
    // What the clock does in a minute waits for nobody. What waits for a person is not said twice.
    const isForPerson = ({ due }: IDueDowntime): boolean => due !== null && due.by !== 'clock';
    const waitingDowntimes = downtimes.filter(isForPerson);
    const others = downtimes.filter((one) => !isForPerson(one));
    const [restoredPanel, troubleRows, { panels, isDoubtful }, untoldPanel, contextPanels] =
      await Promise.all([
        restored.renderRestored(view),
        troubles.listTroubles(view, publication),
        waiting.renderWaiting(view, waitingDowntimes),
        untold.renderUntold(view),
        context.renderContext(view, {
          planned: others.map(({ downtime }) => downtime),
          hasDue: waitingDowntimes.length > 0,
          publication,
        }),
      ]);
    return safeHtml`${renderZoneMarker()}<div class="columns">
<div class="stack">
${restoredPanel}
${renderWrong(troubleRows, isDoubtful)}
${panels}
${untoldPanel}
</div>
<div class="stack">
${contextPanels}
</div>
</div>`;
  }

  /** Reads the page before the draft that is shown on it, so that its revision is never newer than that. */
  private async readView(request: Request, member: ISignedInMember): Promise<IHomeView> {
    const view = await this.services.views.readView(request, member);
    const claims = await this.parts.content.components.listIncidentClaims(view.page.id);
    return { ...view, claims };
  }

  /** @returns the downtime that is running, then what is still to come, the soonest first, and what follows from each. */
  private async listDowntimes(view: IHomeView): Promise<IDueDowntime[]> {
    const { page } = view;
    const { downtimes } = this.parts.content;
    const query = { limit: downtimesInList, isLatestFirst: false };
    const [running, scheduled] = await Promise.all([
      downtimes.list(page.id, { ...query, states: runningStates }),
      downtimes.list(page.id, { ...query, states: [IncidentState.scheduled] }),
    ]);
    return Promise.all(
      [...running, ...scheduled].map(async (downtime) => ({
        downtime,
        due: await this.parts.dues.findDue(view, downtime),
      })),
    );
  }

  private async readPublication({ page }: IHomeView): Promise<IPublicationRow> {
    const [row] = await this.parts.reader.readAll<IPublicationRow>({
      sql: `SELECT publishedAt, failingSince, lastError, strayFileCount FROM publication
  WHERE pageId = ?1`,
      values: [page.id],
    });
    return row ?? { publishedAt: null, failingSince: null, lastError: null, strayFileCount: 0 };
  }
}

/**
 * Answers while there is no page: an owner goes on to the set-up, and anybody else reads who does it.
 *
 * @param member - who came.
 * @returns the way to the set-up.
 * @throws {RequestRefusedException} 404 for somebody who is not an owner.
 */
function leadToSetUp({ role }: ISignedInMember): Response {
  if (role !== MemberRole.owner) {
    const { title, text } = notSetUpWords;
    throw new RequestRefusedException(404, new Map(), { title, text });
  }
  return new Response(null, { status: 303, headers: { Location: '/set-up' } });
}

/** @returns what is wrong. Only when nothing that waits says otherwise is there good news to mark. */
function renderWrong(troubleRows: readonly SafeHtml[], isDoubtful: boolean): SafeHtml {
  const nothing = isDoubtful
    ? safeHtml`<li><p>${words.wrong.noIncidents}</p></li>`
    : safeHtml`<li>${renderMark('ok', words.wrong.nothing)}</li>`;
  return renderPanel(
    words.wrong.title,
    safeHtml`<ul class="rows">${troubleRows.length === 0 ? nothing : troubleRows}</ul>`,
  );
}
