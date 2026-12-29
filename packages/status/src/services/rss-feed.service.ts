import { pageWords } from '../constants/page-words.constant.js';
import type { IFeed } from '../interfaces/i-feed.js';
import type { IFeedEntry } from '../interfaces/i-feed-entry.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/**
 * Writes the feed as RSS 2.0 (F50, SP-71; https://www.rssboard.org/rss-specification, retrieved 2026-12-29).
 *
 * @remarks
 * The address of the feed itself is an Atom element, as the RSS Advisory Board's profile advises
 * (https://www.rssboard.org/rss-profile, retrieved 2026-12-29).
 */
export class RssFeedService {
  /**
   * @param feed - what the feed says.
   * @param feedAddress - the feed's own whole address.
   * @returns the document.
   */
  renderFeed(feed: IFeed, feedAddress: string): SafeHtml {
    return safeHtml`<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${feed.title}</title>
<link>${feed.pageAddress}</link>
<description>${feed.description}</description>
<language>${pageWords.language}</language>
<lastBuildDate>${toRssDate(feed.updatedAtMs)}</lastBuildDate>
<atom:link href="${feedAddress}" rel="self" type="application/rss+xml"/>
${feed.entries.map(renderItem)}</channel>
</rss>
`;
  }
}

/** @returns one item. Its description is HTML, which RSS wants escaped: as a string, `safeHtml` does so. */
function renderItem({ address, content, publishedAtMs, title }: IFeedEntry): SafeHtml {
  return safeHtml`<item>
<title>${title}</title>
<link>${address}</link>
<guid isPermaLink="true">${address}</guid>
<pubDate>${toRssDate(publishedAtMs)}</pubDate>
<description>${content.toString()}</description>
</item>
`;
}

/** @returns a time as RFC 822 has it, with a year of four digits: `Tue, 29 Dec 2026 14:00:00 GMT`. */
function toRssDate(moment: number): string {
  return new Date(moment).toUTCString();
}
