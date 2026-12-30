import { pageWords } from '../constants/page-words.constant.js';
import type { IFeed } from '../interfaces/i-feed.js';
import type { IFeedEntry } from '../interfaces/i-feed-entry.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** Writes the feed as Atom (F50, SP-72; RFC 4287, https://www.rfc-editor.org/rfc/rfc4287, retrieved 2026-12-29). */
export class AtomFeedService {
  /**
   * @param feed - what the feed says.
   * @param feedAddress - the feed's own whole address, which is its id too.
   * @returns the document. The author stands for every entry (RFC 4287 §4.1.1).
   */
  renderFeed(feed: IFeed, feedAddress: string): SafeHtml {
    return safeHtml`<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${pageWords.language}">
<id>${feedAddress}</id>
<title>${feed.title}</title>
<updated>${toAtomDate(feed.updatedAtMs)}</updated>
<author><name>${feed.author}</name></author>
<link rel="self" type="application/atom+xml" href="${feedAddress}"/>
<link rel="alternate" type="text/html" href="${feed.pageAddress}"/>
${feed.entries.map(renderEntry)}</feed>
`;
  }
}

/** @returns one entry. Its content is HTML, which must be escaped (§3.1.1.2): as a string, `safeHtml` does so. */
function renderEntry(entry: IFeedEntry): SafeHtml {
  const { address, content, publishedAtMs, title, updatedAtMs } = entry;
  return safeHtml`<entry>
<id>${address}</id>
<title>${title}</title>
<published>${toAtomDate(publishedAtMs)}</published>
<updated>${toAtomDate(updatedAtMs)}</updated>
<link rel="alternate" type="text/html" href="${address}"/>
<content type="html">${content.toString()}</content>
</entry>
`;
}

/** @returns a time as RFC 3339 has it (§3.3). */
function toAtomDate(moment: number): string {
  return new Date(moment).toISOString();
}
