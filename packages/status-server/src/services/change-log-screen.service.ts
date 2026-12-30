import {
  ChangeActorKind,
  type IChangeListQuery,
  type IChangeRecord,
  type IListedChange,
  type PageTimeService,
} from '@stainlex/status';

import {
  allChanges,
  changeLogFilters,
  changesInList,
} from '../constants/change-log-filters.constant.js';
import { changeLogWords as words } from '../constants/change-log-words.constant.js';
import { changeWords } from '../constants/change-words.constant.js';
import { conflictWords } from '../constants/conflict-words.constant.js';
import { downtimeWords } from '../constants/downtime-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RouteScope } from '../enums/route-scope.enum.js';
import type { IChangeLogFilter } from '../interfaces/i-change-log-filter.js';
import type { IChangeLogView } from '../interfaces/i-change-log-view.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import type { Route } from '../interfaces/i-route.js';
import { renderMessage } from './admin-message.function.js';
import { describeDeed } from './change-deed.function.js';
import { renderOldText } from './change-old-text.function.js';
import type { ChangeThingsService } from './change-things.service.js';
import type { ConflictScreenService } from './conflict-screen.service.js';
import { renderPanel } from './incident-facts.function.js';
import {
  describeZoneInSentence,
  renderZoneMarker,
  resolvePersonZone,
} from './person-zone.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const path = '/log';

/** Said once a person has decided about a change that did not fit. */
const settledMessage = {
  tone: 'done',
  title: conflictWords.settledTitle,
  text: conflictWords.settledText,
} as const;

/** The change log (F50, design appendix §D, screen 9): who did what, when and to what, the newest first. */
export class ChangeLogScreenService {
  /**
   * @param parts - what the screen reads.
   * @param things - knows what the ids in the log are called.
   * @param pageTime - writes days and times.
   * @param conflicts - draws the changes that wait for a person.
   */
  constructor(
    private readonly parts: Pick<IHomeScreenParts, 'pages' | 'content' | 'forms' | 'clock'>,
    private readonly things: ChangeThingsService,
    private readonly pageTime: PageTimeService,
    private readonly conflicts: Pick<ConflictScreenService, 'renderConflicts'>,
  ) {}

  /** @returns the line for the route table. */
  buildRoutes(): readonly Route[] {
    return [
      {
        method: 'GET',
        path,
        role: MemberRole.viewer,
        limit: RouteLimit.read,
        scope: RouteScope.session,
        handle: (request, context) => this.show(request, context),
      },
    ];
  }

  private async show(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const { pages, content, clock } = this.parts;
    const page = await pages.requirePage();
    const { searchParams } = new URL(request.url);
    const filter =
      changeLogFilters.find(({ about }) => about === searchParams.get('about')) ?? allChanges;
    const after = readCursor(searchParams.get('after'));
    const found = await content.changeLog.list(page.id, {
      targetKinds: filter.targetKinds,
      // One more than is shown, which tells whether there are older ones.
      limit: changesInList + 1,
      ...(after === undefined ? {} : { after }),
    });
    const changes = found.slice(0, changesInList);
    const view: IChangeLogView = {
      member,
      zone: resolvePersonZone(request, page.timeZone),
      nowMs: clock.now().getTime(),
      things: await this.things.readThings(page.id, changes, member),
    };
    const isOlder = after !== undefined;
    const isSettled = searchParams.get('done') === 'settled';
    const older = found.length > changes.length ? changes.at(-1) : undefined;
    return pages.toResponse(page, {
      title: words.title,
      menuPath: path,
      member,
      note: safeHtml`<p class="muted">${downtimeWords.list.zone(describeZoneInSentence(view.zone))}</p>`,
      actions: null,
      content: safeHtml`${renderZoneMarker()}${isSettled ? renderMessage(settledMessage) : ''}<div class="stack">
${isOlder ? '' : await this.conflicts.renderConflicts(view, page)}
${this.renderFilter(filter)}
${changes.length === 0 ? renderEmpty(isOlder) : this.renderDays(view, changes)}
${renderPaging(filter, older, isOlder)}
</div>`,
    });
  }

  /** @returns the choice of what to show: a form that only asks, so it needs no script. */
  private renderFilter({ about }: IChangeLogFilter): SafeHtml {
    const list = this.parts.forms.renderSelect({
      name: 'about',
      label: words.about,
      options: changeLogFilters.map((filter) => ({ value: filter.about, label: filter.label })),
      chosen: [about],
    });
    return safeHtml`<form class="log-filter" method="get" action="${path}" autocomplete="off">${list}<button class="button button-secondary">${words.show}</button></form>`;
  }

  /** @returns a panel for each day, the latest first. */
  private renderDays(view: IChangeLogView, changes: readonly IListedChange[]): SafeHtml {
    const { zoneId } = view.zone;
    const days = Map.groupBy(changes, ({ atMs }) => this.pageTime.toDay(atMs, zoneId));
    const panels = [...days].map(([day, changesOfDay]) =>
      renderPanel(
        this.nameDay(day, view),
        safeHtml`<ol class="panel-body steps log">
${changesOfDay.map((change) => this.renderChange(view, change))}</ol>`,
      ),
    );
    return safeHtml`${panels}`;
  }

  /** @returns `Today`, or the day; with its year when that is another one. */
  private nameDay(day: string, { nowMs, zone }: IChangeLogView): string {
    const today = this.pageTime.toDay(nowMs, zone.zoneId);
    if (day === today) {
      return words.today;
    }
    const isThisYear = day.slice(0, 4) === today.slice(0, 4);
    return `${this.pageTime.formatWeekday(day)}${isThisYear ? '' : ` ${day.slice(0, 4)}`}`;
  }

  private renderChange(view: IChangeLogView, change: IListedChange): SafeHtml {
    const { atMs } = change;
    const clock = this.pageTime.formatClock(atMs, view.zone.zoneId);
    return safeHtml`<li><time datetime="${new Date(atMs).toISOString()}">${clock}</time><div><p>${renderSentence(view, change)}</p>${renderOldText(change, view)}</div></li>
`;
  }
}

/** @returns who made a change, such as `Ines Falk` or `The API key Deploy script`. */
function describeMaker({ actor }: IChangeRecord, { things }: IChangeLogView): string {
  const name = actor.id === null ? undefined : things.get(actor.id)?.name;
  if (name === undefined) {
    return changeWords.actors[actor.kind];
  }
  return actor.kind === ChangeActorKind.token ? words.apiKey(name) : name;
}

/** @returns what a change was about, with a link when it has a screen. */
function renderThing({ things }: IChangeLogView, { actor, target }: IChangeRecord): SafeHtml {
  if (actor.id === target.id) {
    return safeHtml`${words.themselves}`;
  }
  const { name, path: address } = things.get(target.id) ?? { name: words.gone, path: null };
  return address === null ? safeHtml`${name}` : safeHtml`<a href="${address}">${name}</a>`;
}

/** @returns who did what to what. */
function renderSentence(view: IChangeLogView, change: IChangeRecord): SafeHtml {
  const deed = describeDeed(change, view.things.get(change.target.id));
  const { before, after = '', isAlone = false } = deed;
  const maker = safeHtml`<b>${describeMaker(change, view)}</b> ${before}`;
  // A comma stands at the word before it.
  const space = after === '' || after.startsWith(',') ? '' : ' ';
  return isAlone ? maker : safeHtml`${maker} ${renderThing(view, change)}${space}${after}`;
}

function renderEmpty(isOlder: boolean): SafeHtml {
  return safeHtml`<section class="panel"><p class="panel-body small muted">${isOlder ? words.nothingOlder : words.nothing}</p></section>`;
}

/** @returns the ways to the older changes and back to the newest ones; nothing when all are on one page. */
function renderPaging(
  { about }: IChangeLogFilter,
  last: IListedChange | undefined,
  isOlder: boolean,
): SafeHtml | string {
  const toAddress = (values: Readonly<Record<string, string>>): string => {
    const query = new URLSearchParams({ ...(about === '' ? {} : { about }), ...values }).toString();
    return query === '' ? path : `${path}?${query}`;
  };
  const links = [
    ...(isOlder
      ? [safeHtml`<a class="button button-secondary" href="${toAddress({})}">${words.newest}</a>`]
      : []),
    ...(last === undefined
      ? []
      : [
          safeHtml`<a class="button button-secondary" href="${toAddress({ after: `${last.atMs}-${last.place}` })}">${words.older}</a>`,
        ]),
  ];
  return links.length === 0
    ? ''
    : safeHtml`<nav class="actions" aria-label="${words.title}">${links}</nav>`;
}

/** @returns where the list before this one ended; nothing for the first list, and for an address somebody made up. */
function readCursor(text: string | null): IChangeListQuery['after'] {
  const [, atMs, place] = /^(\d{1,15})-(\d{1,15})$/.exec(text ?? '') ?? [];
  return atMs === undefined || place === undefined
    ? undefined
    : { atMs: Number(atMs), place: Number(place) };
}
