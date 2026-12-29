import { type IIncidentListEntry, type IIncidentListQuery, IncidentState } from '@stainlex/status';

import {
  incidentsInList,
  openIncidentStates,
  unpublishedEndStates,
} from '../constants/incident-choices.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IIncidentScreenTools } from '../interfaces/i-incident-screen-tools.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import { renderIncidentState, renderPanel, toIncidentPath } from './incident-facts.function.js';
import { renderDone } from './incident-form-state.function.js';
import { renderMark } from './incident-preview.function.js';
import {
  formatClockBeside,
  formatDayAndClock,
  formatPlace,
  renderElapsed,
} from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { list: words } = incidentWords;

/** The incidents that are over for readers, or that readers never saw. */
const pastStates = [IncidentState.resolved, ...unpublishedEndStates];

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
    const view = await pages.readView(member);
    const after = readCursor(new URL(request.url).searchParams.get('after'));
    // One more than is shown, which tells whether there are older ones.
    const query = { states: pastStates, limit: incidentsInList + 1 };
    const past = await content.incidents.list(
      view.page.id,
      after === undefined ? query : { ...query, after },
    );
    const reportLink = safeHtml`<a class="button" href="/incidents/new">${incidentWords.report.title}</a>`;
    return pages.toResponse(view, {
      title: words.title,
      message: renderDone(request),
      note: safeHtml`<p class="muted">${incidentWords.describeZone(formatPlace(view.page.timeZone))}</p>`,
      actions: view.isEditor ? reportLink : null,
      content: safeHtml`<div class="stack">
${after === undefined ? await this.renderNow(view) : ''}
${this.renderPast(view, past)}
</div>`,
    });
  }

  /** @returns the drafts somebody has to decide about, and what is wrong now. */
  private async renderNow(view: IIncidentScreenView): Promise<SafeHtml> {
    const { nowMs, page } = view;
    const { incidents } = this.tools.content;
    const limit = incidentsInList;
    const open = await incidents.list(page.id, { states: openIncidentStates, limit });
    const drafts = await incidents.list(page.id, { states: [IncidentState.draft], limit });
    const toClock = (atMs: number): string => formatClockBeside(atMs, nowMs, page.timeZone);
    const openRows = open.map((entry) => {
      const { startedAt, lastUpdateAt } = entry;
      const text = safeHtml`${words.openFor} ${renderElapsed(startedAt, nowMs)}. ${words.lastUpdate(toClock(lastUpdateAt ?? startedAt))}`;
      return renderRow(entry, text);
    });
    const draftRows = drafts.map((entry) =>
      renderRow(entry, words.failingSince(toClock(entry.startedAt))),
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
  private renderPast(view: IIncidentScreenView, entries: readonly IIncidentListEntry[]): SafeHtml {
    const shown = entries.slice(0, incidentsInList);
    const last = shown.at(-1);
    const rows = shown.map((entry) => renderRow(entry, this.describePast(view, entry)));
    const older =
      last === undefined || entries.length === shown.length
        ? ''
        : safeHtml`<p class="panel-footer"><a href="${`/incidents?after=${last.startedAt}-${last.id}`}">${words.older}</a></p>`;
    return renderRows(words.past, rows, safeHtml`<li><p>${words.nothingPast}</p></li>`, older);
  }

  /** @returns when it was and what it was about, such as `17 Dec, 11:00 to 11:20. Checkout page.` */
  private describePast(
    { nowMs, page: { timeZone }, components }: IIncidentScreenView,
    { startedAt, resolvedAt, components: claimed }: IIncidentListEntry,
  ): string {
    const start = formatDayAndClock(startedAt, nowMs, timeZone);
    const time =
      resolvedAt === null
        ? start
        : words.span(start, formatClockBeside(resolvedAt, startedAt, timeZone));
    const names = components
      .filter(({ id }) => claimed.some((one) => one.id === id))
      .map(({ name }) => name);
    return names.length === 0 ? `${time}.` : `${time}. ${names.join(', ')}.`;
  }
}

/** @returns one incident in a list, with a link to its screen. */
function renderRow(entry: IIncidentListEntry, text: SafeHtml | string): SafeHtml {
  return safeHtml`<li><div><a class="row-title" href="${toIncidentPath(entry)}">${entry.name}</a><p>${text}</p></div>${renderIncidentState(entry)}</li>
`;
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
