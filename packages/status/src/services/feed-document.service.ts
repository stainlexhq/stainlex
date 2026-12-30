import { pageWords } from '../constants/page-words.constant.js';
import type { IFeed } from '../interfaces/i-feed.js';
import type { IFeedEntry } from '../interfaces/i-feed-entry.js';
import type { IPageFile } from '../interfaces/i-page-file.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISitePage } from '../interfaces/i-site-page.js';
import type { AtomFeedService } from './atom-feed.service.js';
import type { IncidentMarkdownService } from './incident-markdown.service.js';
import { readLastChange, readPlannedStart } from './page-events.service.js';
import { toPageTitle, toServiceName } from './page-name.function.js';
import type { PageTimeService } from './page-time.service.js';
import type { RssFeedService } from './rss-feed.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** How many events a feed holds, as Statuspage's own (raw 15 §5.1). */
const entryCount = 25;

/** What XML 1.0 §2.2 does not allow, even as a number: one such character makes the whole feed unreadable. */
const forbiddenInXml = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;

/**
 * Draws `history.rss` and `history.atom`, by which people follow the page without giving an address (F50, task 1767, design
 * appendix §E).
 *
 * @remarks
 * An entry is one event with everything that was said about it. Its id is the address of the event's page, which stays the
 * same whatever is said, so a reader changes the entry it has and does not show a second one.
 */
export class FeedDocumentService {
  /**
   * @param time - writes days and times.
   * @param markdown - draws the texts.
   * @param rss - writes the RSS feed.
   * @param atom - writes the Atom feed.
   */
  constructor(
    private readonly time: PageTimeService,
    private readonly markdown: IncidentMarkdownService,
    private readonly rss: RssFeedService,
    private readonly atom: AtomFeedService,
  ) {}

  /**
   * @param model - the public model.
   * @returns the two feeds. The same model gives the same bytes.
   */
  createFiles(model: ISiteModel): IPageFile[] {
    const feed = this.mapFeed(model);
    const { url } = model.page;
    return [
      createFile('history.rss', this.rss.renderFeed(feed, `${url}/history.rss`)),
      createFile('history.atom', this.atom.renderFeed(feed, `${url}/history.atom`)),
    ];
  }

  /**
   * @returns what both feeds say. The newest events are those that came on the page last, and not those that start last:
   *   else downtime planned for months ahead would keep a new incident out.
   */
  private mapFeed({ changedAtMs, events, page }: ISiteModel): IFeed {
    const newest = [...events]
      .sort((one, other) => other.publishedAtMs - one.publishedAtMs)
      .slice(0, entryCount);
    return {
      title: toPageTitle(page.name),
      description: page.description ?? pageWords.history.whatHappened,
      author: toServiceName(page.name),
      pageAddress: `${page.url}/`,
      updatedAtMs: changedAtMs,
      entries: newest.map((event) => this.mapEntry(event, page)),
    };
  }

  /** @returns one event as an entry. */
  private mapEntry(event: ISiteEvent, page: ISitePage): IFeedEntry {
    return {
      address: `${page.url}/incidents/${encodeURIComponent(event.id)}`,
      title: event.name,
      publishedAtMs: event.publishedAtMs,
      updatedAtMs: readLastChange(event),
      content: this.renderContent(event, page),
    };
  }

  /** @returns the planned window, the postmortem and the updates, the newest first. */
  private renderContent(event: ISiteEvent, { timeZone }: ISitePage): SafeHtml {
    const { postmortem, updates } = event;
    const drawnPostmortem =
      postmortem === null
        ? ''
        : this.renderText(
            pageWords.event.postmortem,
            this.time.formatFullMoment(postmortem.publishedAtMs, timeZone),
            postmortem.text,
          );
    const drawnUpdates = updates.map(({ displayAtMs, editedAtMs, state, text }) => {
      const moment = this.time.formatFullMoment(displayAtMs, timeZone);
      const when = editedAtMs === null ? moment : `${moment} (${pageWords.events.edited})`;
      return this.renderText(pageWords.eventStates[state], when, text);
    });
    const nothingSaid = updates.length === 0 ? safeHtml`<p>${pageWords.event.noUpdates}</p>\n` : '';
    return safeHtml`${this.renderWindow(event, timeZone)}${drawnPostmortem}${drawnUpdates}${nothingSaid}`;
  }

  /** @returns when planned work is, with its days and zone in full: a reader shows no page around it that says them. */
  private renderWindow(event: ISiteEvent, timeZone: string): SafeHtml | string {
    if (event.scheduledUntilMs === null) return '';
    const window = pageWords.events.window(
      this.time.formatFullMoment(readPlannedStart(event), timeZone),
      this.time.formatFullMoment(event.scheduledUntilMs, timeZone),
    );
    return safeHtml`<p>${pageWords.events.plannedMaintenance}, ${window}</p>\n`;
  }

  /** @returns one text under what it is and when it was written. */
  private renderText(label: string, when: string, text: string): SafeHtml {
    return safeHtml`<p><strong>${label}</strong>, ${when}</p>
${this.markdown.renderText(text, 3)}
`;
  }
}

/** @returns one feed as a file, without the characters XML does not allow. */
function createFile(key: string, feed: SafeHtml): IPageFile {
  const text = feed.toString().replace(forbiddenInXml, '\uFFFD');
  return { key, body: new TextEncoder().encode(text) };
}
