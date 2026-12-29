import { newestEventCount } from '../constants/newest-event-count.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IPageAssetKeys } from '../interfaces/i-page-asset-keys.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { EventListService } from './event-list.service.js';
import { toPageAddress } from './page-address.function.js';
import {
  isEnded,
  readLastChange,
  readListedMoment,
  readPlannedStart,
} from './page-events.service.js';
import { renderPageHero } from './page-hero.function.js';
import type { PageShellService } from './page-shell.service.js';
import type { PageTimeService } from './page-time.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const words = pageWords.history;

/** The path of the latest months; each month's own is under it. */
const historyPath = 'history';

/** How many months the latest page shows (F50, design appendix §E). */
const latestMonthCount = 3;

/** What the page of one month needs besides the model. */
interface IMonthFrame {
  assets: IPageAssetKeys;
  /** Every month that has a page, the newest first. */
  months: readonly string[];
  isFinal: boolean;
}

/**
 * Draws what happened, month by month (F50, SP-51): `history` with the latest three, and `history/<yyyy-mm>` with one.
 *
 * @remarks
 * An event is in the month it began in, in the page's time zone. Downtime that is only planned has not happened yet.
 */
export class HistoryPageService {
  /**
   * @param shell - draws the frame.
   * @param time - reads and writes days and months.
   * @param lists - draws an event in a few lines.
   */
  constructor(
    private readonly shell: PageShellService,
    private readonly time: PageTimeService,
    private readonly lists: EventListService,
  ) {}

  /**
   * Lists the months that have a page: from the first one with a part or an event up to now, quiet ones too.
   *
   * @param model - the public model.
   * @returns the months, `YYYY-MM`, the newest first. A month of which the model may lack an event is left out, since its
   *   page would say that less happened than did.
   */
  listMonths(model: ISiteModel): string[] {
    const heldSince = this.findHeldSince(model);
    return this.listAllMonths(model).filter(
      (month) => heldSince === null || `${month}-01` >= heldSince,
    );
  }

  /**
   * Lists the months from the first one with a part or an event up to now, whether the model holds all of their events or
   * not.
   *
   * @param model - the public model, or one with every event there is.
   * @param oldestKept - a month the list goes back to at least, `YYYY-MM`; `null` for none.
   * @returns the months, the newest first.
   */
  listAllMonths(model: ISiteModel, oldestKept: string | null = null): string[] {
    const { components, days, events, page } = model;
    const newest = this.time.toMonth(days.lastDay);
    const beginnings = [
      ...events.filter(hasHappened).map(readListedMoment),
      ...components.map(({ createdAtMs }) => createdAtMs),
    ];
    const first =
      beginnings.length === 0
        ? newest
        : this.time.toMonth(this.time.toDay(Math.min(...beginnings), page.timeZone));
    const oldest = oldestKept !== null && oldestKept < first ? oldestKept : first;
    const months: string[] = [];
    for (let month = newest; month >= oldest; month = this.time.addMonths(month, -1)) {
      months.push(month);
    }
    return months;
  }

  /**
   * @param model - the public model.
   * @param assets - the files the page loads.
   * @returns the whole document with the latest three months.
   */
  renderHistoryPage(model: ISiteModel, assets: IPageAssetKeys): SafeHtml {
    const months = this.listMonths(model);
    const latest = months.slice(0, latestMonthCount);
    const newest = this.time.toMonth(model.days.lastDay);
    const lede = words.months(
      this.time.formatMonth(latest.at(-1) ?? newest),
      this.time.formatMonth(newest),
    );
    return this.shell.renderPage({
      model,
      assets,
      title: words.title,
      navigationPath: historyPath,
      isFinal: false,
      changedAtMs: model.changedAtMs,
      content: safeHtml`${renderPageHero({ title: words.title, lede })}
<div class="container status-main" data-status-key="page">
${latest.map((month) => this.renderLatestMonth(model, month))}${this.renderNeighbours(model, months[latestMonthCount], undefined)}</div>
`,
    });
  }

  /**
   * @param model - the public model.
   * @param month - one of {@link listMonths}.
   * @param assets - the files the page loads.
   * @returns the whole document. Once the month and all that began in it are over, it changes only with an event of its own
   *   and with the page's look.
   */
  renderMonthPage(model: ISiteModel, month: string, assets: IPageAssetKeys): SafeHtml {
    const isOver = this.listEvents(model, month).every(isEnded);
    const months = this.listMonths(model);
    const isFinal = months.indexOf(month) > 0 && isOver;
    return this.renderMonthDocument(model, month, { assets, months, isFinal });
  }

  /**
   * Draws a month the public model does not hold in full any more.
   *
   * @param history - the page with every event there is.
   * @param month - the month.
   * @param months - every month that has a page, the newest first.
   * @param assets - the files the page loads.
   * @returns the whole document. It never asks for a newer version, not even while an event that began in it is still open:
   *   it is drawn again when an event changes, and not with every pass.
   */
  renderOldMonthPage(
    history: ISiteModel,
    month: string,
    months: readonly string[],
    assets: IPageAssetKeys,
  ): SafeHtml {
    return this.renderMonthDocument(history, month, { assets, months, isFinal: true });
  }

  /** @returns the document of one month. */
  private renderMonthDocument(
    model: ISiteModel,
    month: string,
    { assets, isFinal, months }: IMonthFrame,
  ): SafeHtml {
    const place = months.indexOf(month);
    const events = this.listEvents(model, month);
    const title = this.time.formatMonth(month);
    return this.shell.renderPage({
      model,
      assets,
      title,
      navigationPath: historyPath,
      isFinal,
      changedAtMs: isFinal ? findLastChange(events) : model.changedAtMs,
      content: safeHtml`${renderPageHero({ title })}
<div class="container status-main" data-status-key="page">
${this.renderMonth(model, month, words.whatHappened, '')}${this.renderNeighbours(model, months[place + 1], months[place - 1])}</div>
`,
    });
  }

  /** @returns one of the latest months, with the way to its own page. */
  private renderLatestMonth(model: ISiteModel, month: string): SafeHtml {
    const address = toPageAddress(model.page, `${historyPath}/${month}`);
    const link = safeHtml`<a class="panel-link" href="${address}">${words.onlyMonth(this.time.formatMonthName(month))}</a>`;
    return this.renderMonth(model, month, this.time.formatMonth(month), link);
  }

  /** @returns the panel of a month, which says so when nothing happened in it. */
  private renderMonth(
    model: ISiteModel,
    month: string,
    title: string,
    link: SafeHtml | string,
  ): SafeHtml {
    const events = this.listEvents(model, month);
    const isRunning = month === this.time.toMonth(model.days.lastDay);
    const describeNothing = isRunning ? words.nothingYetIn : words.nothingIn;
    const list =
      events.length === 0
        ? safeHtml`<p class="panel-body small muted">${describeNothing(this.time.formatMonthName(month))}</p>\n`
        : safeHtml`${events.map((event) => this.lists.renderListed(event, model.page))}`;
    return safeHtml`<section class="panel" data-status-key="month:${month}" aria-labelledby="month-${month}">
<div class="panel-header"><h2 class="panel-title" id="month-${month}">${title}</h2>${link}</div>
${list}</section>
`;
  }

  /** @returns the ways to the month before and the month after; nothing when there is neither. */
  private renderNeighbours(
    { page }: ISiteModel,
    older: string | undefined,
    newer: string | undefined,
  ): SafeHtml | string {
    if (older === undefined && newer === undefined) return '';
    const renderLink = (
      month: string | undefined,
      describe: (name: string) => string,
    ): SafeHtml | string =>
      month === undefined
        ? ''
        : safeHtml`<a href="${toPageAddress(page, `${historyPath}/${month}`)}">${describe(this.time.formatMonth(month))}</a> `;
    return safeHtml`<nav class="small feeds" aria-label="${words.otherMonths}" data-status-key="other-months">${renderLink(older, words.older)}${renderLink(newer, words.newer)}</nav>
`;
  }

  /** @returns what began in a month or was cancelled in it, the newest first. */
  private listEvents({ events, page }: ISiteModel, month: string): ISiteEvent[] {
    const readMonth = (event: ISiteEvent): string =>
      this.time.toMonth(this.time.toDay(readListedMoment(event), page.timeZone));
    return events
      .filter((event) => hasHappened(event) && readMonth(event) === month)
      .sort((one, other) => readListedMoment(other) - readListedMoment(one));
  }

  /**
   * Finds the day since which the model surely holds every event: it has those of its 90 days, and the newest 50 of all.
   *
   * @returns the first such day; `null` when it holds everything there is.
   */
  private findHeldSince({ days, events, page }: ISiteModel): string | null {
    if (events.length < newestEventCount) return null;
    const beginnings = events.map(readPlannedStart).sort((one, other) => other - one);
    const oldestOfNewest = beginnings[newestEventCount - 1] ?? 0;
    const dayAfter = this.time.addDays(this.time.toDay(oldestOfNewest, page.timeZone), 1);
    return dayAfter < days.firstDay ? dayAfter : days.firstDay;
  }
}

/** @returns whether an event belongs in the history: everything but downtime that is only planned. */
function hasHappened({ state }: ISiteEvent): boolean {
  return state !== PublicEventState.scheduled;
}

/** @returns when the last of the events was changed; `null` without one. */
function findLastChange(events: readonly ISiteEvent[]): number | null {
  return events.length === 0 ? null : Math.max(...events.map(readLastChange));
}
