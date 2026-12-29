import {
  formatWindow,
  type IDowntimeListEntry,
  type IDowntimeListQuery,
  IncidentState,
  type IStatusContentServices,
  joinNames,
  type PageTimeService,
} from '@stainlex/status';

import {
  downtimesInList,
  endedStates,
  runningStates,
} from '../constants/downtime-choices.constant.js';
import { downtimeWords } from '../constants/downtime-words.constant.js';
import { incidentWords } from '../constants/incident-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IDowntimeScreenView } from '../interfaces/i-downtime-screen-view.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import {
  isRunning,
  listComponentNames,
  renderDowntimeState,
  toDowntimePath,
  toShownWindow,
} from './downtime-facts.function.js';
import type { DowntimePageService } from './downtime-page.service.js';
import { renderPanel } from './incident-facts.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { describeZoneInSentence, renderZoneMarker } from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const { list: words, add: addWords } = downtimeWords;

/** The list of downtime (F50, design appendix §D, screen 5): what is running and planned, and what is past. */
export class DowntimeListScreenService {
  /**
   * @param pages - reads the page, and answers.
   * @param content - reads the downtime.
   * @param pageTime - writes days and times.
   */
  constructor(
    private readonly pages: DowntimePageService,
    private readonly content: IStatusContentServices,
    private readonly pageTime: PageTimeService,
  ) {}

  /** @returns the line for the route table. */
  buildRoutes(): readonly Route[] {
    return [
      {
        method: 'GET',
        path: '/downtime',
        role: MemberRole.reader,
        limit: RouteLimit.read,
        scope: RouteScope.session,
        handle: (request, context) => this.show(request, context),
      },
    ];
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const view = await this.pages.readView(request, member);
    const after = readCursor(new URL(request.url).searchParams.get('after'));
    const links = safeHtml`<a class="button button-secondary" href="/incidents/new">${incidentWords.report.title}</a><a class="button button-secondary" href="/downtime/new">${addWords.title}</a>`;
    return this.pages.toResponse(view, {
      title: words.title,
      note: safeHtml`<p class="muted">${words.zone(describeZoneInSentence(view.zone))}</p>`,
      actions: view.isEditor ? links : null,
      content: safeHtml`${renderZoneMarker()}<div class="stack">
${after === undefined ? await this.renderPlanned(view) : ''}
${await this.renderPast(view, after)}
</div>`,
    });
  }

  /** @returns what is running, then what is still to come, the soonest first. */
  private async renderPlanned(view: IDowntimeScreenView): Promise<SafeHtml> {
    const query = { limit: downtimesInList, isLatestFirst: false };
    const { downtimes } = this.content;
    const [running, scheduled] = await Promise.all([
      downtimes.list(view.page.id, { ...query, states: runningStates }),
      downtimes.list(view.page.id, { ...query, states: [IncidentState.scheduled] }),
    ]);
    const rows = [...running, ...scheduled].map((entry) => this.renderRow(view, entry));
    return renderRows(words.planned, rows, words.nothingPlanned);
  }

  /** @returns what is past, and the way to what is older. */
  private async renderPast(
    view: IDowntimeScreenView,
    after: IDowntimeListQuery['after'],
  ): Promise<SafeHtml> {
    const entries = await this.content.downtimes.list(view.page.id, {
      ...{ states: endedStates, isLatestFirst: true },
      // One more than is shown, which tells whether there is older downtime.
      limit: downtimesInList + 1,
      ...(after === undefined ? {} : { after }),
    });
    const shown = entries.slice(0, downtimesInList);
    const last = shown.at(-1);
    const older =
      last === undefined || entries.length === shown.length
        ? ''
        : safeHtml`<p class="panel-footer"><a href="${`/downtime?after=${last.scheduledFor}-${last.id}`}">${words.older}</a></p>`;
    const rows = shown.map((entry) => this.renderRow(view, entry));
    return renderRows(words.past, rows, words.nothingPast, older);
  }

  /** @returns one downtime with a link to its screen, such as `Sun 10 Jan, 22:00 to 23:00. Payments API.` */
  private renderRow(view: IDowntimeScreenView, entry: IDowntimeListEntry): SafeHtml {
    const { zone, nowMs } = view;
    const time = isRunning(entry)
      ? words.until(formatClockBeside(entry.scheduledUntil, nowMs, zone.zoneId))
      : formatWindow(this.pageTime, toShownWindow(entry), zone.zoneId, nowMs);
    const names = joinNames(listComponentNames(view, entry));
    const text = names === '' ? `${time}.` : `${time}. ${names}.`;
    return safeHtml`<li><div><a class="row-title" href="${toDowntimePath(entry)}">${entry.name}</a><p>${text}</p></div>${renderDowntimeState(entry.state)}</li>
`;
  }
}

/** @returns a panel of rows, or what it says without any. */
function renderRows(
  title: string,
  rows: readonly SafeHtml[],
  emptyText: string,
  footer: SafeHtml | string = '',
): SafeHtml {
  const empty = safeHtml`<li><p>${emptyText}</p></li>`;
  return renderPanel(
    title,
    safeHtml`<ul class="rows">${rows.length === 0 ? empty : rows}</ul>${footer}`,
  );
}

/** @returns where the list before this one ended; nothing for the first list, and for an address somebody made up. */
function readCursor(text: string | null): IDowntimeListQuery['after'] {
  const [, scheduledFor, id] = /^(\d{1,15})-(\w{1,40})$/.exec(text ?? '') ?? [];
  return scheduledFor === undefined || id === undefined
    ? undefined
    : { scheduledFor: Number(scheduledFor), id };
}
