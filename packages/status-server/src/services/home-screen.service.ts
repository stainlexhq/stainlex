import { type IDowntimeListEntry, IncidentState } from '@stainlex/status';

import { downtimesInList, runningStates } from '../constants/downtime-choices.constant.js';
import { downtimeWords } from '../constants/downtime-words.constant.js';
import { homeWords as words } from '../constants/home-words.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { notSetUpWords } from '../constants/refusal-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { IHomeServices } from '../interfaces/i-home-services.js';
import type { IHomeView } from '../interfaces/i-home-view.js';
import type { IPublicationRow } from '../interfaces/i-publication-row.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import type { ISignedInMember } from '../interfaces/i-signed-in-member.js';
import { findDueAct } from './downtime-facts.function.js';
import { renderPanel } from './incident-facts.function.js';
import { renderMark } from './incident-preview.function.js';
import {
  describeZoneInSentence,
  renderZoneMarker,
  resolvePersonZone,
} from './person-zone.function.js';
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

  /** @returns the line for the route table. */
  buildRoutes(): readonly Route[] {
    return [
      {
        method: 'GET',
        path,
        role: MemberRole.reader,
        limit: RouteLimit.read,
        scope: RouteScope.session,
        handle: (request, context) => this.show(request, context),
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
      content: await this.renderContent(view),
    });
  }

  private async renderContent(view: IHomeView): Promise<SafeHtml> {
    const { troubles, waiting, context } = this.services;
    const [downtimes, publication] = await Promise.all([
      this.listDowntimes(view),
      this.readPublication(view),
    ]);
    const isDue = (entry: IDowntimeListEntry): boolean => findDueAct(entry, view.nowMs) !== null;
    const due = downtimes.filter(isDue);
    // What waits for a person already is not said twice.
    const planned = downtimes.filter((entry) => !isDue(entry));
    const [troubleRows, { panels, hasDraft }, contextPanels] = await Promise.all([
      troubles.listTroubles(view, publication),
      waiting.renderWaiting(view, due),
      context.renderContext(view, { planned, hasDue: due.length > 0, publication }),
    ]);
    return safeHtml`${renderZoneMarker()}<div class="columns">
<div class="stack">
${renderWrong(troubleRows, hasDraft)}
${panels}
</div>
<div class="stack">
${contextPanels}
</div>
</div>`;
  }

  /** Reads the page before the draft that is shown on it, so that its revision is never newer than that. */
  private async readView(request: Request, member: ISignedInMember): Promise<IHomeView> {
    const view = await this.services.views.readView(member);
    const claims = await this.parts.content.components.listIncidentClaims(view.page.id);
    return { ...view, claims, zone: resolvePersonZone(request, view.page.timeZone) };
  }

  /** @returns the downtime that is running, then what is still to come, the soonest first. */
  private async listDowntimes({ page }: IHomeView): Promise<IDowntimeListEntry[]> {
    const { downtimes } = this.parts.content;
    const query = { limit: downtimesInList, isLatestFirst: false };
    const [running, scheduled] = await Promise.all([
      downtimes.list(page.id, { ...query, states: runningStates }),
      downtimes.list(page.id, { ...query, states: [IncidentState.scheduled] }),
    ]);
    return [...running, ...scheduled];
  }

  private async readPublication({ page }: IHomeView): Promise<IPublicationRow> {
    const [row] = await this.parts.reader.readAll<IPublicationRow>({
      sql: 'SELECT publishedAt, failingSince, lastError FROM publication WHERE pageId = ?1',
      values: [page.id],
    });
    return row ?? { publishedAt: null, failingSince: null, lastError: null };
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

/** @returns what is wrong. Only when no draft waits either is there good news to mark. */
function renderWrong(troubleRows: readonly SafeHtml[], hasDraft: boolean): SafeHtml {
  const nothing = hasDraft
    ? safeHtml`<li><p>${words.wrong.noIncidents}</p></li>`
    : safeHtml`<li>${renderMark('ok', words.wrong.nothing)}</li>`;
  return renderPanel(
    words.wrong.title,
    safeHtml`<ul class="rows">${troubleRows.length === 0 ? nothing : troubleRows}</ul>`,
  );
}
