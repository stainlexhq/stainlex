import type { PageState } from '../constants/page-icons.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IPageAssetKeys } from '../interfaces/i-page-asset-keys.js';
import type { IPageFact } from '../interfaces/i-page-fact.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISitePage } from '../interfaces/i-site-page.js';
import type { ISitePostmortem } from '../interfaces/i-site-postmortem.js';
import { type EventBlockService, renderPlannedWindow } from './event-block.service.js';
import { resolveEventState } from './event-state.function.js';
import type { IncidentMarkdownService } from './incident-markdown.service.js';
import { isEnded, readEnd, readLastChange } from './page-events.service.js';
import { renderPageHero } from './page-hero.function.js';
import type { PageShellService } from './page-shell.service.js';
import type { PageTimeService } from './page-time.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const words = pageWords.event;

/** Draws the page of one incident or downtime, `incidents/<id>`, whose address never changes (F50, SP-50). */
export class IncidentPageService {
  /**
   * @param shell - draws the frame.
   * @param time - writes days and times.
   * @param blocks - draws the event's state, parts and updates.
   * @param markdown - draws the postmortem.
   */
  constructor(
    private readonly shell: PageShellService,
    private readonly time: PageTimeService,
    private readonly blocks: EventBlockService,
    private readonly markdown: IncidentMarkdownService,
  ) {}

  /**
   * @param model - the public model.
   * @param event - one of its events.
   * @param assets - the files the page loads.
   * @returns the whole document. That of an event that is over changes only with the event and with the page's look.
   */
  renderIncidentPage(model: ISiteModel, event: ISiteEvent, assets: IPageAssetKeys): SafeHtml {
    const { page } = model;
    const isFinal = isEnded(event);
    return this.shell.renderPage({
      model,
      assets,
      title: event.name,
      navigationPath: null,
      isFinal,
      changedAtMs: isFinal ? readLastChange(event) : model.changedAtMs,
      content: safeHtml`${this.renderHero(event, page)}
<div class="container status-main" data-status-key="page">
${event.postmortem === null ? '' : this.renderPostmortem(event.postmortem, page)}${this.renderStory(event, page)}</div>
`,
    });
  }

  /** @returns the event's state, its name, when it was and how bad. */
  private renderHero(event: ISiteEvent, page: ISitePage): SafeHtml {
    const isMaintenance = event.kind === EventKind.maintenance;
    return renderPageHero({
      tone: resolveTone(event),
      attributes: renderPlannedWindow(event),
      above: this.blocks.renderState(event),
      title: event.name,
      lede: isMaintenance
        ? `${pageWords.events.plannedMaintenance}, ${this.blocks.describeWindow(event, page)}`
        : null,
      facts: this.listFacts(event, page),
    });
  }

  /** @returns when it began, when it ended or was last spoken of, and its impact. */
  private listFacts(event: ISiteEvent, { timeZone }: ISitePage): IPageFact[] {
    const { impact, kind, startedAtMs, state } = event;
    if (state === PublicEventState.scheduled) return [];
    const toFigure = (label: string, moment: number): IPageFact => ({
      label,
      value: this.time.formatFullMoment(moment, timeZone),
      isFigure: true,
    });
    if (state === PublicEventState.cancelled) {
      return [toFigure(pageWords.eventStates[state], readEnd(event))];
    }
    const [newest] = event.updates;
    const facts = [toFigure(pageWords.headline.started, startedAtMs)];
    if (isEnded(event)) {
      facts.push(toFigure(words.ended, readEnd(event)));
    } else if (newest !== undefined) {
      facts.push(toFigure(pageWords.headline.lastUpdate, newest.displayAtMs));
    }
    if (kind === EventKind.incident && impact !== IncidentImpact.none) {
      const value = pageWords.impacts[impact];
      facts.push({ label: pageWords.headline.impact, value, isFigure: false });
    }
    return facts;
  }

  /** @returns the affected parts, with everything that was said beside them. */
  private renderStory(event: ISiteEvent, page: ISitePage): SafeHtml {
    const hasParts = event.components.length > 0;
    const parts = hasParts
      ? safeHtml`<div class="event-side">
<div class="panel-header"><h2 class="panel-title">${words.affectedParts}</h2></div>
${this.blocks.renderComponents(event)}</div>
`
      : '';
    const updates =
      event.updates.length === 0
        ? safeHtml`<p class="panel-body small muted">${words.noUpdates}</p>\n`
        : this.blocks.renderUpdates(event, page);
    return safeHtml`<article class="panel event-story${hasParts ? ' event-wide' : ''}" data-status-key="event:${event.id}" aria-labelledby="updates">
${parts}<div>
<div class="panel-header"><h2 class="panel-title" id="updates">${words.updates}</h2></div>
${updates}</div>
</article>
`;
  }

  /** @returns what the team wrote afterwards. */
  private renderPostmortem(
    { publishedAtMs, text }: ISitePostmortem,
    { timeZone }: ISitePage,
  ): SafeHtml {
    const day = this.time.formatDayWithYear(this.time.toDay(publishedAtMs, timeZone));
    return safeHtml`<section class="panel" data-status-key="postmortem" aria-labelledby="postmortem">
<div class="panel-header"><h2 class="panel-title" id="postmortem">${words.postmortem}</h2> <span class="small muted">${words.published(day)}</span></div>
<div class="panel-body written">${this.markdown.renderText(text, 3)}</div>
</section>
`;
  }
}

/** @returns the state whose colours the page's top takes; none when the event is over, since it is no news any more. */
function resolveTone(event: ISiteEvent): PageState | null {
  if (isEnded(event)) return null;
  return event.kind === EventKind.maintenance ? 'maintenance' : resolveEventState(event);
}
