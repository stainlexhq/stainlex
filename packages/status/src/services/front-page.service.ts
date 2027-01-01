import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import type { IFrontPageDrawings } from '../interfaces/i-front-page-drawings.js';
import type { IPageAssetKeys } from '../interfaces/i-page-asset-keys.js';
import type { IPageEvents } from '../interfaces/i-page-events.js';
import type { IPageHeadline } from '../interfaces/i-page-headline.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISitePage } from '../interfaces/i-site-page.js';
import type { EventBlockService } from './event-block.service.js';
import { toHeadlineText } from './headline-parts.function.js';
import { isHub } from './is-hub.function.js';
import { renderWhileCurrent, whileCurrent } from './known-state.function.js';
import { toPageAddress } from './page-address.function.js';
import type { PageEventsService } from './page-events.service.js';
import type { PageHeadlineService } from './page-headline.service.js';
import { renderPageHero } from './page-hero.function.js';
import { renderPageIcon } from './page-icon.function.js';
import type { PageShellService } from './page-shell.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Draws the page a reader opens in an outage (F50 look §4).
 *
 * @remarks
 * What is wrong comes first, then downtime that runs or is near, the parts with their uptime, the other status pages the
 * team lists, what is planned, and what is past. The order is that of the HTML, so it is the same on a phone and for a screen reader.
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
    const { blocks, components, linkedPages, lists, signUp } = this.drawings;
    const { page } = model;
    const isOnHub = isHub(model);
    return this.shell.renderPage({
      model,
      assets,
      title: toHeadlineText(headline),
      ...(headline.isAboutStates === true ? { oldTitle: unknownTitleText } : {}),
      navigationPath: '',
      isFinal: false,
      changedAtMs: model.changedAtMs,
      content: safeHtml`${renderHeadline(headline, page)}
<div class="container status-main" data-status-key="page">
${events.openIncidents.map((incident) => blocks.renderEvent(incident, page, true))}${renderDowntime(blocks, events, page)}${components.renderComponents(model)}${linkedPages.renderList(model, assets)}${lists.renderPlanned(events, page, isOnHub)}<div class="columns columns-even" data-status-key="past-and-updates">
${lists.renderPast(events.pastEvents, page, isOnHub)}${renderUpdates(page, signUp.renderForm(model))}</div>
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

/** What a hub says in place of its headline once nobody knows the states it rests on. */
const [beforeUnknown, highlightedUnknown] = linkedPageWords.headline.noInformation;
const unknownTitleText = `${beforeUnknown}${highlightedUnknown}`;
const unknownTitle = safeHtml`${beforeUnknown}${highlight(highlightedUnknown)}`;

/** @returns the one phrase of the headline that has the colours of the state. */
function highlight(phrase: string): SafeHtml {
  return safeHtml`<span class="highlight">${phrase}</span>`;
}

/** @returns the headline with one highlighted phrase, under the team's own line. */
function renderHeadline(headline: IPageHeadline, page: ISitePage): SafeHtml {
  const { after, before, facts, highlighted, isAboutStates = false, lede, state } = headline;
  const title = safeHtml`${before}${highlighted === '' ? '' : highlight(highlighted)}${after}`;
  return renderPageHero({
    tone: state,
    attributes: '',
    above: page.headline === null ? null : safeHtml`<p class="small muted">${page.headline}</p>`,
    title: isAboutStates ? renderWhileCurrent(title, unknownTitle) : title,
    lede,
    facts,
    factAttributes: isAboutStates ? whileCurrent : '',
  });
}

/** @returns the ways to hear of a change: by email, when there is a form for that, and by the feeds, which always work. */
function renderUpdates(page: ISitePage, signUpForm: SafeHtml | null): SafeHtml {
  const feeds = [
    ['history.rss', 'feed', pageWords.feeds.rss],
    ['history.atom', 'feed', pageWords.feeds.atom],
    ['api/v2/summary.json', 'json', pageWords.feeds.json],
  ] as const;
  const links = feeds.map(
    ([key, icon, label]) =>
      safeHtml`<a href="${toPageAddress(page, key)}">${renderPageIcon(icon)}${label}</a> `,
  );
  return safeHtml`<section class="panel updates-panel" id="get-updates" data-status-key="get-updates" aria-labelledby="updates">
<div class="panel-header"><h2 class="panel-title" id="updates">${pageWords.shell.getUpdates}</h2></div>
${signUpForm ?? ''}<div class="${signUpForm === null ? 'panel-body small' : 'panel-footer'} feeds">${links}</div>
</section>
`;
}
