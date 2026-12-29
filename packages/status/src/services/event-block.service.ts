import { stateByStatus } from '../constants/page-states.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteEventComponent } from '../interfaces/i-site-event-component.js';
import type { ISiteEventUpdate } from '../interfaces/i-site-event-update.js';
import type { ISitePage } from '../interfaces/i-site-page.js';
import { resolveEventState } from './event-state.function.js';
import type { IncidentMarkdownService } from './incident-markdown.service.js';
import { toEventAddress } from './page-address.function.js';
import { readPlannedStart } from './page-events.service.js';
import { renderPageState } from './page-icon.function.js';
import type { PageTimeService } from './page-time.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** Draws one incident or downtime in full: its state, its name, what it affects and everything that was said (F50 look §6). */
export class EventBlockService {
  /**
   * @param time - writes days and times.
   * @param markdown - draws the texts.
   */
  constructor(
    private readonly time: PageTimeService,
    private readonly markdown: IncidentMarkdownService,
  ) {}

  /**
   * @param event - the event.
   * @param page - the page, for its zone and address.
   * @param isWide - whether it takes the page's whole width, with the updates beside it.
   * @returns the panel.
   */
  renderEvent(event: ISiteEvent, page: ISitePage, isWide: boolean): SafeHtml {
    const titleId = `event-${event.id}`;
    const head = safeHtml`<header class="event-head">
${this.renderState(event)}
<h2 class="event-title" id="${titleId}"><a href="${toEventAddress(page, event.id)}">${event.name}</a></h2>
${event.kind === EventKind.maintenance ? safeHtml`<p class="event-when">${this.describeWindow(event, page)}</p>\n` : ''}</header>
${this.renderComponents(event)}`;
    return safeHtml`<article class="panel${isWide ? ' event-wide' : ''}" data-status-key="event:${event.id}" aria-labelledby="${titleId}"${renderPlannedWindow(event)}>
${isWide ? safeHtml`<div class="event-side">\n${head}</div>\n` : head}${this.renderUpdates(event, page)}</article>
`;
  }

  /**
   * @param event - an event.
   * @param page - the page, for its zone.
   * @returns everything that was said about it, the newest first.
   */
  renderUpdates({ id, updates }: ISiteEvent, page: ISitePage): SafeHtml {
    return safeHtml`<ol class="timeline" data-status-key="updates:${id}">
${updates.map((update) => this.renderUpdate(update, page))}</ol>
`;
  }

  /**
   * @param event - a downtime.
   * @param page - the page, for its zone.
   * @returns its planned window, such as `Sunday 10 January, 17:00 to 18:00`.
   */
  describeWindow(event: ISiteEvent, { timeZone }: ISitePage): string {
    const start = readPlannedStart(event);
    const startDay = this.time.toDay(start, timeZone);
    const startText = `${this.time.formatWeekday(startDay)}, ${this.time.formatClock(start, timeZone)}`;
    return event.scheduledUntilMs === null
      ? startText
      : pageWords.events.window(
          startText,
          this.time.formatEnd(event.scheduledUntilMs, timeZone, startDay),
        );
  }

  /**
   * @param event - an event.
   * @returns its state; planned work has two, and the page's script changes to the second when the time has come.
   */
  renderState(event: ISiteEvent): SafeHtml {
    const state = renderPageState(resolveEventState(event), pageWords.eventStates[event.state]);
    return event.state === PublicEventState.scheduled
      ? safeHtml`<span data-status-window="planned">${state}</span>${renderWindowNow()}`
      : state;
  }

  /**
   * @param event - an event.
   * @returns the parts it names, with what it says about each; planned work has not changed any yet.
   */
  renderComponents({ components, state }: ISiteEvent): SafeHtml | string {
    if (components.length === 0) return '';
    const renderStatus = ({ status }: ISiteEventComponent): SafeHtml | string =>
      state === PublicEventState.scheduled
        ? ''
        : safeHtml` ${renderPageState(stateByStatus[status], pageWords.statuses[status].label)}`;
    return safeHtml`<ul class="event-parts">
${components.map((one) => safeHtml`<li><b>${one.name}</b>${renderStatus(one)}</li>\n`)}</ul>
`;
  }

  /** @returns one update, with the time the page shows for it. */
  private renderUpdate(update: ISiteEventUpdate, { timeZone }: ISitePage): SafeHtml {
    const { displayAtMs, editedAtMs, id, state, text } = update;
    const day = this.time.formatShortDay(this.time.toDay(displayAtMs, timeZone));
    const edited =
      editedAtMs === null ? '' : safeHtml` <span class="muted">${pageWords.events.edited}</span>`;
    return safeHtml`<li class="timeline-item" data-status-key="update:${id}">
<p class="timeline-state">${pageWords.eventStates[state]}${edited}</p><time datetime="${new Date(displayAtMs).toISOString()}">${day}, ${this.time.formatClock(displayAtMs, timeZone)}</time>
<div class="timeline-text written">${this.markdown.renderText(text, 3)}</div>
</li>
`;
  }
}

/** @returns the label the page's script shows while a planned window runs that nobody has started. */
export function renderWindowNow(): SafeHtml {
  return safeHtml`<span data-status-window="now" hidden>${renderPageState('scheduled', pageWords.events.windowNow)}</span>`;
}

/**
 * @param event - an event.
 * @returns the attributes that tell the page's script a planned window; none for any other event.
 */
export function renderPlannedWindow(event: ISiteEvent): SafeHtml | string {
  if (event.state !== PublicEventState.scheduled || event.scheduledUntilMs === null) return '';
  const starts = new Date(readPlannedStart(event)).toISOString();
  return safeHtml` data-status-starts="${starts}" data-status-ends="${new Date(event.scheduledUntilMs).toISOString()}"`;
}
