import { pageWords } from '../constants/page-words.constant.js';
import type { IFrontPageDrawings } from '../interfaces/i-front-page-drawings.js';
import type { IPageAssetKeys } from '../interfaces/i-page-asset-keys.js';
import type { IPageEvents } from '../interfaces/i-page-events.js';
import type { IPageFact } from '../interfaces/i-page-fact.js';
import type { IPageHeadline } from '../interfaces/i-page-headline.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISitePage } from '../interfaces/i-site-page.js';
import type { EventBlockService } from './event-block.service.js';
import { toPageAddress } from './page-address.function.js';
import type { PageEventsService } from './page-events.service.js';
import type { PageHeadlineService } from './page-headline.service.js';
import type { PageShellService } from './page-shell.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws the page a reader opens in an outage (F50 look §4).
 *
 * @remarks
 * What is wrong comes first, then downtime that runs or is near, the parts with their uptime, what is planned, and what is
 * past. The order is that of the HTML, so it is the same on a phone and for a screen reader.
 */
export class FrontPageService {
  /**
   * @param shell - draws the frame.
   * @param events - sorts the events into their places.
   * @param headlines - says what is wrong in one sentence.
   * @param drawings - draws what stands under the headline.
   */
  constructor(
    private readonly shell: PageShellService,
    private readonly events: PageEventsService,
    private readonly headlines: PageHeadlineService,
    private readonly drawings: IFrontPageDrawings,
  ) {}

  /**
   * @param model - the public model.
   * @param assets - the files the page loads.
   * @returns the whole document; the same model and files give the same bytes.
   */
  renderFrontPage(model: ISiteModel, assets: IPageAssetKeys): SafeHtml {
    const events = this.events.sortEvents(model);
    const headline = this.headlines.resolveHeadline(model, events);
    const { blocks, components, lists } = this.drawings;
    const { page } = model;
    return this.shell.renderPage({
      model,
      assets,
      title: `${headline.before}${headline.highlighted}${headline.after}`,
      navigationPath: '',
      isFinal: false,
      content: safeHtml`${renderHeadline(headline, page)}
<div class="container status-main" data-status-key="page">
${events.openIncidents.map((incident) => blocks.renderEvent(incident, page, true))}${renderDowntime(blocks, events, page)}${components.renderComponents(model)}${lists.renderPlanned(events, page)}<div class="columns columns-even" data-status-key="past-and-updates">
${lists.renderPast(events.pastEvents, page)}${renderFeeds(page)}</div>
</div>
`,
    });
  }
}

/** @returns downtime that runs or is near: one across the page, or several beside each other. */
function renderDowntime(
  blocks: EventBlockService,
  { runningDowntime, soonDowntime }: IPageEvents,
  page: ISitePage,
): SafeHtml {
  const downtime = [...runningDowntime, ...soonDowntime];
  const isOnlyOne = downtime.length === 1;
  const drawn = safeHtml`${downtime.map((event) => blocks.renderEvent(event, page, isOnlyOne))}`;
  return downtime.length < 2
    ? drawn
    : safeHtml`<div class="columns columns-even" data-status-key="downtime">
${drawn}</div>
`;
}

/** @returns the headline with one highlighted phrase, the line under it and the facts. */
function renderHeadline(headline: IPageHeadline, page: ISitePage): SafeHtml {
  const { after, before, facts, highlighted, lede, state } = headline;
  // An incident without an impact has no colour of its own, and the light behind the headline steps back all the same.
  const tone = state === 'unknown' ? 'degraded' : state;
  const phrase = highlighted === '' ? '' : safeHtml`<span class="highlight">${highlighted}</span>`;
  const ownLine =
    page.headline === null ? '' : safeHtml`<p class="small muted">${page.headline}</p>\n`;
  return safeHtml`<section class="status-hero is-${tone}" data-status-key="headline"><div class="container">
${ownLine}<h1>${before}${phrase}${after}</h1>
${lede === null ? '' : safeHtml`<p class="status-lede">${lede}</p>\n`}${facts.length === 0 ? '' : safeHtml`<dl class="status-facts">${facts.map(renderFact)}</dl>\n`}</div></section>`;
}

/** @returns one fact under the headline. */
function renderFact({ isFigure, label, value }: IPageFact): SafeHtml {
  return safeHtml`<div><dt>${label}</dt><dd${isFigure ? safeHtml` class="figure"` : ''}>${value}</dd></div>`;
}

/** @returns the ways to hear of a change. Sign-up by email joins them with the emails themselves. */
function renderFeeds(page: ISitePage): SafeHtml {
  const feeds = [
    ['history.rss', pageWords.feeds.rss],
    ['history.atom', pageWords.feeds.atom],
    ['api/v2/summary.json', pageWords.feeds.json],
  ] as const;
  const links = feeds.map(
    ([key, label]) => safeHtml`<a href="${toPageAddress(page, key)}">${label}</a> `,
  );
  return safeHtml`<section class="panel updates-panel" id="get-updates" data-status-key="get-updates" aria-labelledby="updates">
<div class="panel-header"><h2 class="panel-title" id="updates">${pageWords.shell.getUpdates}</h2></div>
<div class="panel-body small feeds">${links}</div>
</section>
`;
}
