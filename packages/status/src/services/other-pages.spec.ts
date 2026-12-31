import { describe, expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { createStatusPageServices } from '../status-page.module.js';
import { exampleAssets } from '../test-support/front-page-models.spec-support.js';
import {
  createFinishedIncident,
  createHistoryModel,
  createJanuaryModel,
  createQuietModel,
} from '../test-support/history-models.spec-support.js';
import { createComponent, createEvent } from '../test-support/site-model-parts.spec-support.js';
import { toPlainText } from '../test-support/plain-text.spec-support.js';
import { listUnsafeMarkup } from '../test-support/unsafe-markup.spec-support.js';

const { historyPage, incidentPage, notFoundPage, uptimePage } = createStatusPageServices();

/** @returns the page of one event of a model. */
function drawIncident(model: ISiteModel, id: string): string {
  const event = model.events.find((one) => one.id === id);
  if (event === undefined) throw new Error(`the model has no event ${id}`);
  return incidentPage.renderIncidentPage(model, event, exampleAssets).toString();
}

/** @returns the page of one month. */
function drawMonth(model: ISiteModel, month: string): string {
  return historyPage.renderMonthPage(model, month, exampleAssets).toString();
}

/** @returns the page of the latest months. */
function drawHistory(model: ISiteModel): string {
  return historyPage.renderHistoryPage(model, exampleAssets).toString();
}

/** @returns the page of uptime by month. */
function drawUptime(model: ISiteModel): string {
  return uptimePage.renderUptimePage(model, exampleAssets).toString();
}

/** @returns every page of a model but the front page. */
function drawAll(model: ISiteModel): string[] {
  return [
    drawHistory(model),
    ...historyPage.listMonths(model).map((month) => drawMonth(model, month)),
    drawUptime(model),
    ...model.events.map(({ id }) => drawIncident(model, id)),
    notFoundPage.renderNotFoundPage(model, exampleAssets).toString(),
  ];
}

/** @returns what a page says about itself to its script. */
function readRoot(page: string, name: string): string | undefined {
  return new RegExp(`<html [^>]*data-status-${name}="([^"]*)"`).exec(page)?.[1];
}

/** @returns the figures of a part on the uptime page, by month. */
function readFigures(page: string, id: string): string[] {
  const [row = ''] = new RegExp(`data-status-key="part:${id}">[^]*?</li>`).exec(page) ?? [];
  return [...row.matchAll(/<span class="figure">(.*?)<\/span> /g)].map(([, figure = '']) =>
    toPlainText(figure),
  );
}

/** @returns the same model after a pass that changed something else. */
function publishAgain(model: ISiteModel): ISiteModel {
  return { ...model, serial: model.serial + 1, changedAtMs: model.changedAtMs + 60_000 };
}

describe('the other pages (F50, task 1734)', () => {
  it('gives every incident an address that never changes', () => {
    const model = createHistoryModel();
    const address = 'href="/incidents/late-webhooks"';
    expect(drawMonth(model, '2026-10')).toContain(address);

    const renamed = {
      ...model,
      events: model.events.map((event) => ({ ...event, name: 'Another name' })),
    };
    expect(drawMonth(renamed, '2026-10')).toContain(address);
    expect(drawMonth(renamed, '2026-10')).not.toContain('Webhooks arrive late');

    // An id that came from elsewhere cannot leave its folder.
    const odd = createEvent('../a b"', 'Odd', '2026-12-01T10:00Z');
    expect(drawHistory({ ...model, events: [odd] })).toContain('href="/incidents/..%2Fa%20b%22"');
  });

  it('lists a month with nothing in it', () => {
    const model = createHistoryModel();

    expect(historyPage.listMonths(model)).toEqual([
      '2026-12',
      '2026-11',
      '2026-10',
      '2026-09',
      '2026-08',
    ]);
    expect(drawHistory(model)).toContain('Nothing happened in November.');
    expect(drawMonth(model, '2026-11')).toContain('Nothing happened in November.');
    expect(drawHistory({ ...model, events: [] })).toContain(
      'Nothing has happened in December so far.',
    );
  });

  it('marks an edited update', () => {
    const page = drawIncident(createHistoryModel(), 'late-webhooks');

    expect(page).toContain(
      '<p class="timeline-state">Resolved <span class="muted">edited</span></p>',
    );
    expect(page.match(/>edited</g)).toHaveLength(1);
  });

  it('draws an incident with its parts, its times, its updates and its postmortem', () => {
    const page = drawIncident(createHistoryModel(), 'late-webhooks');

    expect(page).toContain('<title>Webhooks arrive late | Larkmoor status</title>');
    expect(page).toContain('<h1>Webhooks arrive late</h1>');
    expect(page).toContain('<dd class="figure">3 October 2026, 09:00 EDT</dd>');
    expect(page).toContain('<dt>Ended</dt><dd class="figure">3 October 2026, 10:00 EDT</dd>');
    expect(page).toContain('Published 6 October 2026');
    expect(page).toContain('<h3>What happened</h3>');
    expect(page).toContain('<strong>None were lost.</strong>');
    const places = ['id="postmortem"', '>Affected components<', 'id="updates"'];
    expect(places.map((text) => page.indexOf(text))).toEqual(
      places.map((text) => page.indexOf(text)).sort((one, other) => one - other),
    );
  });

  it('draws planned work with its window, which its script can mark', () => {
    const page = drawIncident(createJanuaryModel(), 'webhook-address');

    expect(page).toMatch(
      /<section class="status-hero is-maintenance"[^>]* data-status-starts="2027-01-13T10:00:00.000Z" data-status-ends="[^"]*">/,
    );
    expect(page).toContain('<span data-status-window="now" hidden>');
    expect(page).toContain('Planned maintenance, Wednesday 13 January, 05:00 to 05:30');
    expect(page).not.toContain('Started');
    expect(drawIncident(createQuietModel(), 'upgrade')).toContain('There is no update yet.');
  });

  it('puts an event in the month it began in, in the page’s own time zone', () => {
    const model = createQuietModel();
    // 1 December in UTC is still 30 November in New York.
    const events = [createEvent('night', 'A late evening', '2026-12-01T03:00Z')];

    expect(drawMonth({ ...model, events }, '2026-11')).toContain('A late evening');
    expect(drawMonth({ ...model, events }, '2026-12')).not.toContain('A late evening');
  });

  it('keeps planned work out of the history until it begins, and shows what was cancelled', () => {
    const page = drawHistory(createHistoryModel());

    expect(page).not.toContain('Database upgrade');
    expect(page).toContain(
      '<p>Planned maintenance, Sunday 25 October, 00:00 to 02:00. We found a way without it.</p>',
    );
    expect(drawHistory(createJanuaryModel())).toContain(
      '<p>Planned maintenance, Sunday 10 January, 17:00 to 18:00. The planned work has started.</p>',
    );
  });

  it('leaves out a month of which the model may lack an event', () => {
    const model = createHistoryModel();
    const createEvents = (count: number): ISiteEvent[] =>
      Array.from({ length: count }, (_, index) =>
        createEvent(
          `e${index}`,
          `Event ${index}`,
          `2026-12-${String(28 - (index % 28)).padStart(2, '0')}T10:00Z`,
        ),
      );

    // The model holds 90 days, from 1 October on, and the newest 50 events.
    expect(historyPage.listMonths({ ...model, events: createEvents(50) }).at(-1)).toBe('2026-10');
    expect(historyPage.listMonths({ ...model, events: createEvents(49) }).at(-1)).toBe('2026-08');
    const old = createEvent('old', 'Old', '2026-08-20T10:00Z', {
      state: PublicEventState.resolved,
    });
    const withOld = [...createEvents(49), old];
    expect(historyPage.listMonths({ ...model, events: withOld }).at(-1)).toBe('2026-09');
  });

  it('works out each month in whole days, and says where it knows nothing', () => {
    const page = drawUptime(createHistoryModel());

    expect(page).toContain('Whole days from 1 October 2026 to 28 December 2026.');
    // One hour of 744 in full, and one at 30%, rounded down; the day the clocks change is an hour longer, in November.
    expect(readFigures(page, 'refunds')).toEqual(['Oct 99.86%', 'Nov 100%', 'Dec 100%']);
    expect(readFigures(page, 'webhooks')).toEqual(['Oct 99.95%', 'Nov 100%', 'Dec 100%']);
    expect(readFigures(page, 'reports')).toEqual(['Oct 100%', 'Nov 100%', 'Dec 100%']);
    expect(readFigures(page, 'sandbox')).toEqual(['Oct –no information', 'Nov 100%', 'Dec 100%']);
    expect(readFigures(drawUptime(createJanuaryModel()), 'refunds')).toHaveLength(4);
  });

  it('shows no uptime a team does not show, and no part it hides', () => {
    const model = createHistoryModel();
    const hidden = createComponent('one', 'Hidden part', { isShownOnlyWhenDegraded: true });
    const plain = createComponent('two', 'Plain part', { uptime: null });
    const page = drawUptime({ ...model, components: [hidden, plain] });

    expect(page).toContain('This page does not show uptime.');
    expect(page).not.toMatch(/Hidden part|Plain part|%/);
  });

  it('writes an old page again only when its own event changed', () => {
    const model = createHistoryModel();
    const later = publishAgain(model);

    for (const id of ['late-webhooks', 'network']) {
      expect(drawIncident(later, id)).toBe(drawIncident(model, id));
      expect(readRoot(drawIncident(model, id), 'serial')).toBe('final');
    }
    for (const month of ['2026-11', '2026-10', '2026-08']) {
      expect(drawMonth(later, month)).toBe(drawMonth(model, month));
      expect(readRoot(drawMonth(model, month), 'serial')).toBe('final');
    }
    const notFound = notFoundPage.renderNotFoundPage(model, exampleAssets).toString();
    expect(notFoundPage.renderNotFoundPage(later, exampleAssets).toString()).toBe(notFound);
    expect(readRoot(notFound, 'serial')).toBe('final');

    const finished = createFinishedIncident();
    expect(readRoot(drawIncident(model, finished.id), 'changed')).toBe('2026-10-06T15:00:00.000Z');
  });

  it('keeps asking for news on a page that can still change', () => {
    const model = createHistoryModel();
    const pages = [
      drawHistory(model),
      drawUptime(model),
      drawMonth(model, '2026-12'),
      drawIncident(model, 'card-payments'),
      drawIncident(model, 'upgrade'),
    ];
    // An incident of November that is still open keeps its month alive.
    const long = createEvent('long', 'A long one', '2026-11-20T10:00Z');
    pages.push(drawMonth({ ...model, events: [long] }, '2026-11'));

    expect(pages.map((page) => readRoot(page, 'serial'))).toEqual(pages.map(() => '44'));
  });

  it('gives every page one headline, one main part and keys that stand once', () => {
    for (const model of [createHistoryModel(), createJanuaryModel(), createQuietModel()]) {
      for (const page of drawAll(model)) {
        const keys = [...page.matchAll(/data-status-key="([^"]*)"/g)].map(([, key]) => key);
        const ids = [...page.matchAll(/ id="([^"]*)"/g)].map(([, id]) => id);

        expect(new Set(keys).size).toBe(keys.length);
        expect(new Set(ids).size).toBe(ids.length);
        expect(page.match(/<h1>/g)).toHaveLength(1);
        expect(page.match(/<main /g)).toHaveLength(1);
        expect(listUnsafeMarkup(page)).toEqual([]);
      }
      expect(drawAll(model)).toEqual(drawAll(model));
    }
  });

  it('links only to pages that are there', () => {
    for (const model of [createHistoryModel(), createJanuaryModel(), createQuietModel()]) {
      const months = historyPage.listMonths(model);
      const known = new Set([
        ...['', 'history', 'uptime', '#get-updates'].map((path) => `/${path}`),
        ...months.map((month) => `/history/${month}`),
        ...model.events.map(({ id }) => `/incidents/${id}`),
      ]);
      const links = drawAll(model).flatMap((page) =>
        [...page.matchAll(/<a [^>]*href="(\/[^"]*)"/g)].map(([, address = '']) => address),
      );

      expect(links.filter((address) => !known.has(address))).toEqual([]);
      expect(new Set(links).size).toBeGreaterThan(5);
    }
  });

  it('leads on from an address without a page, also without the script', () => {
    const page = notFoundPage
      .renderNotFoundPage(createHistoryModel(), { ...exampleAssets, scriptKey: null })
      .toString();

    for (const path of ['/', '/history', '/uptime']) expect(page).toContain(`<a href="${path}">`);
    expect(page).toContain('data-status-id-pattern="[a-z0-9]{12,40}"');
  });

  it('escapes hostile names', () => {
    const hostile = `"><img src=x onerror=alert(1)>'&`;
    const model = createHistoryModel();
    const event = model.events[0];
    if (event === undefined) throw new Error('the model has no event');
    const pages = drawAll({
      ...model,
      page: { ...model.page, name: hostile },
      groups: model.groups.map((group) => ({ ...group, name: hostile })),
      components: model.components.map((part) => ({ ...part, name: hostile })),
      events: [
        {
          ...event,
          name: hostile,
          components: [{ componentId: 'x', name: hostile, status: ComponentStatus.majorOutage }],
          updates: event.updates.map((update) => ({ ...update, text: hostile })),
          postmortem: { text: hostile, publishedAtMs: 0 },
        },
      ],
    });

    for (const page of pages) {
      expect(page).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(page).not.toContain('<img');
    }
  });
});
