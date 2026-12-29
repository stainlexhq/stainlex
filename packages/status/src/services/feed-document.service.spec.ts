import { describe, expect, it } from 'vitest';

import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { createGoodDayModel } from '../test-support/front-page-models.spec-support.js';
import {
  findAll,
  findOnly,
  type IFeedElement,
  parseFeed,
  readFeedTexts,
} from '../test-support/feeds.spec-support.js';
import {
  createFinishedIncident,
  createHistoryModel,
} from '../test-support/history-models.spec-support.js';
import {
  createDowntime,
  createEvent,
  createUpdate,
} from '../test-support/site-model-parts.spec-support.js';

const { cancelled, identified, investigating } = PublicEventState;

const pageUrl = 'https://status.larkmoor.example';
const atomNamespace = 'http://www.w3.org/2005/Atom';

/** RFC 822 §5 with the four-digit year RSS 2.0 prefers. */
const rssDate = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/;
/** RFC 3339 §5.6, with the capital `T` and `Z` of RFC 4287 §3.3. */
const atomDate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/** @returns the channel of a model's RSS feed. */
function readChannel(model: ISiteModel): IFeedElement {
  return findOnly(parseFeed(readFeedTexts(model).get('history.rss') ?? ''), 'channel');
}

/** @returns the root of a model's Atom feed. */
function readAtom(model: ISiteModel): IFeedElement {
  return parseFeed(readFeedTexts(model).get('history.atom') ?? '');
}

/** @returns the text of the only element with a name. */
function readText(parent: IFeedElement, name: string): string {
  return findOnly(parent, name).text;
}

/** @returns the good day with other events. */
function withEvents(events: ISiteModel['events']): ISiteModel {
  return { ...createGoodDayModel(), events };
}

/** @returns the title, the id and the content of each entry of both feeds, the RSS feed's first. */
function readEntries(model: ISiteModel): string[][][] {
  return [
    findAll(readChannel(model), 'item').map((item) =>
      ['title', 'guid', 'description'].map((name) => readText(item, name)),
    ),
    findAll(readAtom(model), 'entry').map((entry) =>
      ['title', 'id', 'content'].map((name) => readText(entry, name)),
    ),
  ];
}

describe('FeedDocumentService (F50, task 1767)', () => {
  it('passes the RSS and Atom rules', () => {
    const model = createHistoryModel();

    // RSS 2.0, "Required channel elements" and "Elements of <item>".
    const rss = parseFeed(readFeedTexts(model).get('history.rss') ?? '');
    expect([rss.name, rss.attributes]).toEqual([
      'rss',
      { version: '2.0', 'xmlns:atom': atomNamespace },
    ]);
    const channel = readChannel(model);
    expect(readText(channel, 'title')).toBe('Larkmoor status');
    expect(readText(channel, 'link')).toBe(`${pageUrl}/`);
    expect(readText(channel, 'description')).not.toBe('');
    expect(readText(channel, 'language')).toBe('en');
    expect(readText(channel, 'lastBuildDate')).toMatch(rssDate);
    // RSS Advisory Board's profile, "atom:link".
    expect(findOnly(channel, 'atom:link').attributes).toEqual({
      ...{ href: `${pageUrl}/history.rss`, rel: 'self', type: 'application/rss+xml' },
    });
    const items = findAll(channel, 'item');
    expect(items).toHaveLength(model.events.length);
    for (const item of items) {
      expect(readText(item, 'title')).not.toBe('');
      expect(readText(item, 'description')).not.toBe('');
      expect(readText(item, 'pubDate')).toMatch(rssDate);
      expect(findOnly(item, 'guid').attributes).toEqual({ isPermaLink: 'true' });
      expect(readText(item, 'guid')).toBe(readText(item, 'link'));
    }

    // RFC 4287 §4.1.1, §4.1.2 and §4.2.
    const feed = readAtom(model);
    expect([feed.name, feed.attributes]).toEqual([
      'feed',
      { xmlns: atomNamespace, 'xml:lang': 'en' },
    ]);
    expect(readText(feed, 'id')).toBe(`${pageUrl}/history.atom`);
    expect(readText(feed, 'title')).toBe('Larkmoor status');
    expect(readText(feed, 'updated')).toBe(new Date(model.changedAtMs).toISOString());
    expect(readText(findOnly(feed, 'author'), 'name')).toBe('Larkmoor');
    expect(findAll(feed, 'link').map(({ attributes }) => attributes)).toEqual([
      { rel: 'self', type: 'application/atom+xml', href: `${pageUrl}/history.atom` },
      { rel: 'alternate', type: 'text/html', href: `${pageUrl}/` },
    ]);
    const entries = findAll(feed, 'entry');
    expect(entries).toHaveLength(model.events.length);
    for (const entry of entries) {
      expect(readText(entry, 'title')).not.toBe('');
      expect(readText(entry, 'published')).toMatch(atomDate);
      expect(readText(entry, 'updated')).toMatch(atomDate);
      expect(findOnly(entry, 'content')).toMatchObject({
        ...{ attributes: { type: 'html' }, children: [] },
      });
      expect(findOnly(entry, 'link').attributes).toEqual({
        ...{ rel: 'alternate', type: 'text/html', href: readText(entry, 'id') },
      });
    }
    const ids = entries.map((entry) => readText(entry, 'id'));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(`${pageUrl}/incidents/late-webhooks`);
  });

  it('keeps the id of an entry when it is updated', () => {
    const before = createEvent('open', 'Payments fail', '2026-12-29T14:00Z', {
      updates: [createUpdate('u-1', investigating, '2026-12-29T14:05Z', 'We are looking.')],
    });
    const after = {
      ...{ ...before, name: 'Some payments fail', state: identified },
      updatedAtMs: Date.parse('2026-12-29T15:00Z'),
      updates: [
        createUpdate('u-2', identified, '2026-12-29T15:00Z', 'We found it.'),
        ...before.updates,
      ],
    };
    const readIds = (model: ISiteModel): string[][] =>
      readEntries(model).map((entries) => entries.map(([, id = '']) => id));

    const address = `${pageUrl}/incidents/open`;
    expect(readIds(withEvents([before]))).toEqual([[address], [address]]);
    expect(readIds(withEvents([after]))).toEqual([[address], [address]]);

    const [item] = findAll(readChannel(withEvents([after])), 'item');
    const [entry] = findAll(readAtom(withEvents([after])), 'entry');
    if (item === undefined || entry === undefined) throw new Error('A feed has no entry.');
    expect(readText(item, 'title')).toBe('Some payments fail');
    expect(readText(item, 'pubDate')).toBe('Tue, 29 Dec 2026 14:00:00 GMT');
    expect(readText(entry, 'published')).toBe('2026-12-29T14:00:00.000Z');
    expect(readText(entry, 'updated')).toBe('2026-12-29T15:00:00.000Z');
  });

  it('shows hostile text as text in a reader', () => {
    const hostile = `<script>alert("1")</script> ]]> &amp; <b title='x'>`;
    const text = `${hostile}\n\n[words](javascript:alert(1)) ![x](https://example.com/x.png)`;
    // Characters XML forbids, even written as a number (XML 1.0 §2.2): one would make the whole feed unreadable.
    const forbidden = 'a\u0000b\u0008c\u001Bd\uFFFEe\uD800f';
    const model = withEvents([
      createEvent('../a b"&', hostile, '2026-12-29T14:00Z', {
        updates: [createUpdate('u-1', investigating, '2026-12-29T14:05Z', text)],
      }),
      createEvent('odd', forbidden, '2026-12-28T14:00Z', {
        updates: [createUpdate('u-2', investigating, '2026-12-28T14:05Z', forbidden)],
      }),
    ]);
    model.page = { ...model.page, name: hostile, description: hostile };

    expect(readText(readChannel(model), 'title')).toContain(hostile);
    expect(readText(readChannel(model), 'description')).toBe(hostile);
    expect(readText(readAtom(model), 'title')).toContain(hostile);
    for (const [first, second] of readEntries(model)) {
      const [title, id, content = ''] = first ?? [];
      expect(title).toBe(hostile);
      expect(id).toBe(`${pageUrl}/incidents/..%2Fa%20b%22%26`);
      // The content is HTML once the XML is read, so the text must be escaped in it as well.
      expect(content).toContain('&lt;script&gt;alert(&quot;1&quot;)&lt;/script&gt;');
      expect(content).not.toMatch(/<script|<b |<img|javascript:/);
      expect(second?.[0]).toBe('a\uFFFDb\uFFFDc\uFFFDd\uFFFDe\uFFFDf');
    }
    for (const feed of readFeedTexts(model).values()) {
      expect(feed).not.toMatch(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/u);
    }
  });

  it('holds the 25 events that came on the page last', () => {
    const startOfDecember = Date.parse('2026-12-01T00:00Z');
    const past = Array.from({ length: 30 }, (_, index) =>
      createEvent(`past-${String(index)}`, 'Past', '2026-12-01T00:00Z', {
        publishedAtMs: startOfDecember - index,
      }),
    );
    // It starts after all the others, but was planned long before them.
    const planned = createDowntime(
      'planned',
      'Planned',
      ['2027-06-01T10:00Z', '2027-06-01T11:00Z'],
      {
        publishedAtMs: startOfDecember - 1000,
      },
    );
    const newest = past.slice(0, 25).map(({ id }) => `${pageUrl}/incidents/${id}`);

    for (const entries of readEntries(withEvents([planned, ...past]))) {
      expect(entries.map(([, id]) => id)).toEqual(newest);
    }
    expect(readEntries(withEvents([]))).toEqual([[], []]);
  });

  it('tells everything that was said, the newest first, each with its state and time', () => {
    const [[rssEntry] = [], [atomEntry] = []] = readEntries(withEvents([createFinishedIncident()]));
    const content = rssEntry?.[2] ?? '';

    expect(atomEntry?.[2]).toBe(content);
    const places = [
      '<p><strong>Postmortem</strong>, 6 October 2026, 11:00 EDT</p>',
      '<h3>What happened</h3>',
      '<p><strong>Resolved</strong>, 3 October 2026, 10:00 EDT (edited)</p>',
      '<strong>None were lost.</strong>',
      '<p><strong>Investigating</strong>, 3 October 2026, 09:08 EDT</p>',
    ].map((words) => content.indexOf(words));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((one, other) => one - other));

    const [entry] = findAll(readAtom(withEvents([createFinishedIncident()])), 'entry');
    // Publishing the postmortem is the last change.
    expect(entry && readText(entry, 'updated')).toBe('2026-10-06T15:00:00.000Z');
  });

  it('says when planned work is, with the zone, because a reader shows no page around it', () => {
    const window = ['2027-01-10T22:00Z', '2027-01-10T23:00Z'] as const;
    const [[silent, called] = []] = readEntries(
      withEvents([
        createDowntime('silent', 'Silent', window),
        createDowntime('called', 'Called off', window, {
          ...{ state: cancelled, publishedAtMs: 0 },
          updates: [createUpdate('u-1', cancelled, '2026-12-29T15:00Z', '')],
        }),
      ]),
    );
    const when = 'Planned maintenance, 10 January 2027, 17:00 EST to 10 January 2027, 18:00 EST';

    expect(silent?.[2]).toContain(`<p>${when}</p>`);
    expect(silent?.[2]).toContain('There is no update yet.');
    expect(called?.[2]).toContain('<strong>Cancelled</strong>, 29 December 2026, 10:00 EST');
  });

  it('gives the same bytes for the same model', () => {
    expect([...readFeedTexts(createHistoryModel())]).toEqual([
      ...readFeedTexts(createHistoryModel()),
    ]);
  });
});
