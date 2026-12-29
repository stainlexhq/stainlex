import { pageWords } from '../constants/page-words.constant.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IPageEvents } from '../interfaces/i-page-events.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISitePage } from '../interfaces/i-site-page.js';
import {
  type EventBlockService,
  renderPlannedWindow,
  renderWindowNow,
} from './event-block.service.js';
import { resolveEventState } from './event-state.function.js';
import { toEventAddress, toPageAddress } from './page-address.function.js';
import { readEnd } from './page-events.service.js';
import { renderPageState } from './page-icon.function.js';
import type { PageTimeService } from './page-time.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { renderUpdateText } from './update-text.function.js';

const words = pageWords.events;

/** Draws the lists of events that are not news now: downtime planned for later, and the last 14 days (F50 look §4). */
export class EventListService {
  /**
   * @param time - writes days and times.
   * @param blocks - writes planned windows.
   */
  constructor(
    private readonly time: PageTimeService,
    private readonly blocks: EventBlockService,
  ) {}

  /**
   * @param events - the page's events by place.
   * @param page - the page.
   * @returns the panel of downtime planned for later; nothing when all there is stands above it in full.
   */
  renderPlanned(events: IPageEvents, page: ISitePage): SafeHtml | string {
    const { laterDowntime, runningDowntime, soonDowntime } = events;
    const isShownAbove = runningDowntime.length + soonDowntime.length > 0;
    if (isShownAbove && laterDowntime.length === 0) return '';
    const note = soonDowntime.length > 0 ? words.later : words.nothingSoon;
    const list =
      laterDowntime.length === 0
        ? safeHtml`<p class="panel-body small muted">${words.nothingPlanned}</p>\n`
        : safeHtml`<p class="panel-body small muted planned-none">${note}</p>
${laterDowntime.map((event) => this.renderLater(event, page))}`;
    return safeHtml`<section class="panel" data-status-key="planned" aria-labelledby="planned">
<div class="panel-header"><h2 class="panel-title" id="planned">${words.plannedMaintenance}</h2></div>
${list}</section>
`;
  }

  /**
   * @param pastEvents - what ended in the last 14 days, the newest first.
   * @param page - the page.
   * @returns the panel, which says so when nothing did.
   */
  renderPast(pastEvents: readonly ISiteEvent[], page: ISitePage): SafeHtml {
    const list =
      pastEvents.length === 0
        ? safeHtml`<p class="panel-body small muted">${words.nothingHappened}</p>\n`
        : safeHtml`${pastEvents.map((event) => this.renderPastEvent(event, page))}<p class="panel-footer">${words.nothingElse}</p>\n`;
    return safeHtml`<section class="panel past-panel" data-status-key="past" aria-labelledby="past">
<div class="panel-header"><h2 class="panel-title" id="past">${words.pastDays}</h2><a class="panel-link" href="${toPageAddress(page, 'history')}">${words.fullHistory}</a></div>
${list}</section>
`;
  }

  /** @returns one downtime planned for later. */
  private renderLater(event: ISiteEvent, page: ISitePage): SafeHtml {
    return safeHtml`<article class="past" data-status-key="event:${event.id}"${renderPlannedWindow(event)}>
<h3><a href="${toEventAddress(page, event.id)}">${event.name}</a></h3>
<p>${this.blocks.describeWindow(event, page)}</p>
${renderWindowNow()}
</article>
`;
  }

  /** @returns one past event with the last thing that was said about it. */
  private renderPastEvent(event: ISiteEvent, page: ISitePage): SafeHtml {
    const isCancelled = event.state === PublicEventState.cancelled;
    const moment = isCancelled ? readEnd(event) : event.startedAtMs;
    const day = this.time.toDay(moment, page.timeZone);
    const lastWords = event.updates[0]?.text ?? '';
    const text =
      event.kind === EventKind.maintenance
        ? `${words.plannedMaintenance}, ${this.describePastWindow(event, page)}. ${lastWords}`
        : lastWords;
    return safeHtml`<article class="past" data-status-key="event:${event.id}">
<div class="past-head"><h3><a href="${toEventAddress(page, event.id)}">${event.name}</a></h3> <time datetime="${day}">${this.time.formatShortDay(day)}</time></div>
${renderUpdateText(text)}
${renderPageState(resolveEventState(event), pageWords.eventStates[event.state])}
</article>
`;
  }

  /** @returns when the work was: only the times when the day stands beside the name already. */
  private describePastWindow(event: ISiteEvent, page: ISitePage): string {
    if (event.state === PublicEventState.cancelled) return this.blocks.describeWindow(event, page);
    const { timeZone } = page;
    const startDay = this.time.toDay(event.startedAtMs, timeZone);
    return words.window(
      this.time.formatClock(event.startedAtMs, timeZone),
      this.time.formatEnd(readEnd(event), timeZone, startDay),
    );
  }
}
