import { type IIncidentListEntry, type IIncidentListQuery, IncidentState } from '@stainlex/status';

import {
  componentsInRow,
  incidentsInList,
  incidentsToSearch,
  openIncidentStates,
  unpublishedEndStates,
} from '../constants/incident-choices.constant.js';
import { incidentTextLimits } from '../constants/incident-text-limits.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IIncidentScreenTools } from '../interfaces/i-incident-screen-tools.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import { renderIncidentRow, renderOpenTime, renderPanel } from './incident-facts.function.js';
import { renderDone } from './incident-form-state.function.js';
import { renderMark } from './incident-preview.function.js';
import { formatClockBeside, formatDayAndClock } from './incident-time.function.js';
import { describeTimes, renderZoneMarker } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { list: words } = incidentWords;

/** The incidents that are over for readers, or that readers never saw. */
const pastStates = [IncidentState.resolved, ...unpublishedEndStates];

/** Every incident there is, for a search. */
const allStates = [IncidentState.draft, ...openIncidentStates, ...pastStates];

/** @returns what the list asks for: one more than it shows, which tells whether there are older ones. */
function buildQuery(titlePart: string, after: IIncidentListQuery['after']): IIncidentListQuery {
  return {
    ...(titlePart === '' ? { states: pastStates } : { states: allStates, titlePart }),
    ...(after === undefined ? {} : { after }),
    limit: incidentsInList + 1,
  };
}

/** @returns the field that finds an incident, with the way back to all of them. It works without a script. */
function renderSearch(titlePart: string): SafeHtml {
  const all =
    titlePart === ''
      ? ''
      : safeHtml`<a class="button button-quiet" href="/incidents">${words.showAll}</a>`;
  return safeHtml`<form class="log-filter" method="get" action="/incidents" role="search"><div><label class="label" for="find">${words.find}</label><input class="input" type="search" id="find" name="find" value="${titlePart}" maxlength="${incidentTextLimits.name}" autocomplete="off"></div><button class="button button-secondary">${words.findButton}</button>${all}</form>`;
}

/** @returns the address of the list that goes on after an incident. */
function toListAddress(titlePart: string, last: IIncidentListEntry): string {
  const query = {
    ...(titlePart === '' ? {} : { find: titlePart }),
    after: `${last.startedAt}-${last.id}`,
  };
  return `/incidents?${new URLSearchParams(query).toString()}`;
}

/** The list of incidents (F50, design appendix §D, screen 3): what waits, what is wrong now, and what is past. */
export class IncidentListScreenService {
  /** @param tools - what the screens of the incidents work with. */
  constructor(private readonly tools: IIncidentScreenTools) {}

  /** @returns the line for the route table. */
  buildRoutes(): readonly Route[] {
    return [
      {
        method: 'GET',
        path: '/incidents',
        role: MemberRole.reader,
        limit: RouteLimit.read,
        scope: RouteScope.session,
        handle: (request, context) => this.show(request, context),
      },
    ];
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const { pages, content } = this.tools;
    const view = await pages.readView(request, member);
    const { searchParams } = new URL(request.url);
    const after = readCursor(searchParams.get('after'));
    const titlePart = (searchParams.get('find') ?? '').trim();
    const listed = await content.incidents.list(view.page.id, buildQuery(titlePart, after));
    const isSearchable = listed.length > incidentsToSearch || titlePart !== '';
    const isFirstList = after === undefined && titlePart === '';
    const reportLink = safeHtml`<a class="button" href="/incidents/new">${incidentWords.report.title}</a>`;
    return pages.toResponse(view, {
      title: words.title,
      message: renderDone(request),
      note: safeHtml`<p class="muted">${describeTimes(view.zone)}</p>`,
      actions: view.isEditor ? reportLink : null,
      content: safeHtml`${renderZoneMarker()}<div class="stack">
${isFirstList ? await this.renderNow(view) : ''}
${isSearchable ? renderSearch(titlePart) : ''}
${this.renderPast(view, listed, titlePart)}
</div>`,
    });
  }

  /** @returns the drafts somebody has to decide about, and what is wrong now. */
  private async renderNow(view: IIncidentScreenView): Promise<SafeHtml> {
    const {
      nowMs,
      page,
      zone: { zoneId },
    } = view;
    const { incidents } = this.tools.content;
    const limit = incidentsInList;
    const open = await incidents.list(page.id, { states: openIncidentStates, limit });
    const drafts = await incidents.list(page.id, { states: [IncidentState.draft], limit });
    const toClock = (atMs: number): string => formatClockBeside(atMs, nowMs, zoneId);
    const openRows = open.map((entry) =>
      renderIncidentRow(entry, renderOpenTime(entry, nowMs, zoneId)),
    );
    const draftRows = drafts.map((entry) =>
      renderIncidentRow(entry, words.failingSince(toClock(entry.startedAt))),
    );
    // Only when nothing waits either is there good news to mark.
    const nothingWrong =
      drafts.length === 0
        ? safeHtml`<li>${renderMark('ok', words.nothingWrong)}</li>`
        : safeHtml`<li><p>${words.nothingWrong}</p></li>`;
    return safeHtml`${renderRows(words.waiting, draftRows, safeHtml`<li><p>${words.nothingWaiting}</p></li>`)}
${renderRows(words.wrongNow, openRows, nothingWrong)}`;
  }

  /** @returns what is past, and the way to what is older. */
  private renderPast(
    view: IIncidentScreenView,
    entries: readonly IIncidentListEntry[],
    titlePart: string,
  ): SafeHtml {
    const isSearch = titlePart !== '';
    const shown = entries.slice(0, incidentsInList);
    const last = shown.at(-1);
    const rows = shown.map((entry) => renderIncidentRow(entry, this.describePast(view, entry)));
    const older =
      last === undefined || entries.length === shown.length
        ? ''
        : safeHtml`<p class="panel-footer"><a href="${toListAddress(titlePart, last)}">${words.older}</a></p>`;
    const empty = isSearch ? words.nothingFound : words.nothingPast;
    const title = isSearch ? words.found(titlePart) : words.past;
    return renderRows(title, rows, safeHtml`<li><p>${empty}</p></li>`, older);
  }

  /** @returns when it was and what it was about, such as `17 Dec, 11:00 to 11:20. Checkout page.` */
  private describePast(
    { nowMs, zone: { zoneId }, components }: IIncidentScreenView,
    { startedAt, resolvedAt, components: claimed }: IIncidentListEntry,
  ): string {
    const start = formatDayAndClock(startedAt, nowMs, zoneId);
    const time =
      resolvedAt === null
        ? start
        : words.span(start, formatClockBeside(resolvedAt, startedAt, zoneId));
    const names = components
      .filter(({ id }) => claimed.some((one) => one.id === id))
      .map(({ name }) => name);
    if (names.length === 0) {
      return `${time}.`;
    }
    const others = names.length - componentsInRow;
    const more = others > 0 ? words.andMore(others) : '';
    return `${time}. ${names.slice(0, componentsInRow).join(', ')}${more}.`;
  }
}

/** @returns a panel of rows, or what it says without any. */
function renderRows(
  title: string,
  rows: readonly SafeHtml[],
  empty: SafeHtml,
  footer: SafeHtml | string = '',
): SafeHtml {
  return renderPanel(
    title,
    safeHtml`<ul class="rows">${rows.length === 0 ? empty : rows}</ul>${footer}`,
  );
}

/** @returns where the list before this one ended; nothing for the first list, and for an address somebody made up. */
function readCursor(text: string | null): IIncidentListQuery['after'] {
  const [, startedAt, id] = /^(\d{1,15})-(\w{1,40})$/.exec(text ?? '') ?? [];
  return startedAt === undefined || id === undefined
    ? undefined
    : { startedAt: Number(startedAt), id };
}
