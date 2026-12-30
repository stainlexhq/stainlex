import { gzipSync } from 'node:zlib';

import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { siteModelSchema } from '../schemas/site-model.schema.js';
import { createStatusPageServices } from '../status-page.module.js';
import {
  createDowntimeModel,
  createGoodDayModel,
  createIncidentModel,
  exampleAssets,
} from '../test-support/front-page-models.spec-support.js';
import {
  createComponent,
  createEvent,
  createUptime,
} from '../test-support/site-model-parts.spec-support.js';
import { listUnsafeMarkup } from '../test-support/unsafe-markup.spec-support.js';

const { frontPage } = createStatusPageServices();
const hostileText = `"><img src=x onerror=alert(1)>'&`;

/** @returns the page as text. */
function draw(model: ISiteModel): string {
  return frontPage.renderFrontPage(model, exampleAssets).toString();
}

/** @returns the text of a value with every string in it replaced, except where only certain words are allowed. */
function makeHostile<T>(value: T, key = ''): T {
  const allowed = ['timeZone', 'firstDay', 'lastDay', 'startDate', 'state', 'status', 'kind'];
  const allowedToo = ['impact', 'shownStatus', 'ownStatus', 'overallStatus', 'theme', 'groupId'];
  if (typeof value === 'string') {
    if ([...allowed, ...allowedToo].includes(key)) return value;
    // Ids stay apart from each other, and a group's id is what its parts name.
    return (key === 'id' ? value : hostileText) as T;
  }
  if (Array.isArray(value)) return value.map((entry) => makeHostile<unknown>(entry)) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, entry]) => [name, makeHostile<unknown>(entry, name)]),
  ) as T;
}

/** @returns a page with many parts in groups of 25, as a large company has. */
function createLargeModel(
  partCount: number,
  change: (index: number) => Partial<ISiteComponent>,
): ISiteModel {
  const groupCount = Math.ceil(partCount / 25);
  return {
    ...createGoodDayModel(),
    groups: Array.from({ length: groupCount }, (_, position) => ({
      id: `group${String(position).padStart(7, '0')}`,
      name: `Region ${position}`,
      description: null,
      position,
      createdAtMs: 0,
      updatedAtMs: 0,
    })),
    components: Array.from({ length: partCount }, (_, index) =>
      createComponent(`part${String(index).padStart(8, '0')}`, `Payments API ${index}`, {
        groupId: `group${String(Math.floor(index / 25)).padStart(7, '0')}`,
        ...change(index),
      }),
    ),
  };
}

describe('FrontPageService (F50, task 1733)', () => {
  it('puts an open incident before the components', () => {
    const page = draw(createIncidentModel());

    const places = [
      '<h1>Payments API and one more component are <span class="highlight">affected</span></h1>',
      'data-status-key="event:card-payments"',
      'data-status-key="parts"',
      'data-status-key="planned"',
      'data-status-key="past"',
      'data-status-key="get-updates"',
    ].map((text) => page.indexOf(text));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((one, other) => one - other));
  });

  it('shows a word and a shape with every colour', () => {
    const statuses = Object.values(ComponentStatus);
    const model = createIncidentModel();
    const components = statuses.map((shownStatus, position) =>
      createComponent(`part-${position}`, `Part ${position}`, { shownStatus, position }),
    );
    const pages = [draw({ ...model, components }), draw(createDowntimeModel())];

    for (const page of pages) {
      const states = [...page.matchAll(/<span class="state state-(\w+)">(.*?)<\/span>/g)];
      expect(states.length).toBeGreaterThan(5);
      for (const [, name = '', content = ''] of states) {
        expect(content).toMatch(new RegExp(`^<svg [^>]*><use href="#icon-${name}"/></svg>[A-Z]`));
        expect(page).toContain(`<symbol id="icon-${name}"`);
      }
    }
    const shapes = [...(pages[0] ?? '').matchAll(/<symbol id="icon-(\w+)".*?>(.*?)<\/symbol>/g)];
    expect(shapes.map(([, name]) => name)).toEqual(
      expect.arrayContaining(['ok', 'maintenance', 'degraded', 'partial', 'major']),
    );
    expect(new Set(shapes.map(([, , drawing]) => drawing)).size).toBe(shapes.length);
  });

  it('escapes hostile names everywhere', () => {
    for (const model of [createIncidentModel(), createDowntimeModel(), createGoodDayModel()]) {
      const page = draw(makeHostile(model));

      expect(page).toContain('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;&#39;&amp;');
      expect(page).not.toContain('<img src=x');
      expect(page).not.toContain('"><img');
    }
  });

  it('draws only links that open a page or an email', () => {
    const model = createGoodDayModel();
    const links = ['javascript:alert(1)', 'data:text/html,x', '/privacy', 'mailto:a@example.com'];
    const page = draw({
      ...model,
      page: { ...model.page, links: links.map((url) => ({ label: `Link ${url}`, url })) },
    });

    expect(page.match(/Link [^<]*/g)).toEqual(['Link mailto:a@example.com']);
  });

  it('puts the logo of each feed before its words, and draws it once', () => {
    const page = draw(createGoodDayModel());
    const feeds = /<div class="panel-body small feeds">(.*?)<\/div>/.exec(page)?.[1] ?? '';
    const links = [
      ...feeds.matchAll(/<a href="[^"]*">(<svg [^>]*>)<use href="#icon-(\w+)"\/><\/svg>/g),
    ];

    expect(links.map(([, , name]) => name)).toEqual(['feed', 'feed', 'json']);
    expect(links.every(([link]) => link.includes('aria-hidden="true"'))).toBe(true);
    expect(page.match(/<symbol id="icon-feed"/g)).toHaveLength(1);
    expect(page.match(/<symbol id="icon-json"/g)).toHaveLength(1);
  });

  it('stays under 100 KB compressed and 1 MB raw with 1,100 components', () => {
    // A row is measured as the look guide does, §10. Every tenth part had trouble, and one incident is open.
    const large = createLargeModel(1100, (index) =>
      index % 10 === 0
        ? {
            uptime: createUptime(99.98, [
              { firstDay: '2026-11-03', dayCount: 2, status: ComponentStatus.partialOutage },
            ]),
          }
        : {},
    );
    const page = draw({ ...large, events: createIncidentModel().events });
    const rows = page.match(/<li class="part [^]*?<\/li>/g) ?? [];

    expect(rows).toHaveLength(1100);
    expect(Buffer.byteLength(rows[1] ?? '')).toBeLessThanOrEqual(440);

    // The worst case: every part has a description, had trouble, and has days without information before it.
    const worst = createLargeModel(1100, (index) => ({
      description: `Take and look up card payments ${index}`,
      uptime: createUptime(99.98, [
        { firstDay: '2026-11-03', dayCount: 2, status: ComponentStatus.partialOutage },
      ]),
    }));
    const worstPage = draw({
      ...worst,
      // The form for emails names every component once more.
      page: { ...worst.page, subscriberUrl: 'https://status-mail.example.net' },
      events: createIncidentModel().events,
    });
    expect(gzipSync(worstPage).length).toBeLessThan(100_000);
    expect(Buffer.byteLength(worstPage)).toBeLessThan(1_000_000);
  });

  it('opens a closed group that has trouble', () => {
    const large = createLargeModel(101, (index) =>
      index === 30 ? { shownStatus: ComponentStatus.degradedPerformance } : {},
    );
    const small = createLargeModel(100, () => ({}));
    const readOpen = (page: string): boolean[] =>
      [...page.matchAll(/<details class="part-group"[^>]*?( open)?>/g)].map(
        ([, open]) => open !== undefined,
      );

    expect(readOpen(draw(large))).toEqual([false, true, false, false, false]);
    expect(readOpen(draw(small))).toEqual([true, true, true, true]);
  });

  it('asks no other host for anything', () => {
    const model = createIncidentModel();
    const page = draw({
      ...model,
      page: { ...model.page, logoKey: 'assets/0d.png', url: 'https://larkmoor.example/status' },
    });

    const loaded = [
      ...page.matchAll(/<(?:link|script|img|iframe|form)\b[^>]*?(?:href|src)="([^"]*)"/g),
    ];
    expect(loaded.map(([, address]) => address)).toEqual([
      '/status/assets/0b.svg',
      '/status/assets/0a.css',
      '/status/assets/0c.js',
      '/status/assets/0d.png',
    ]);
    expect(page).toContain(
      'content="default-src &#39;none&#39;; script-src &#39;self&#39;; style-src &#39;self&#39;;',
    );
    expect(listUnsafeMarkup(page)).toEqual([]);
  });

  it('carries what its script reads', () => {
    const incident = draw(createIncidentModel());
    const downtime = draw(createDowntimeModel());

    expect(incident).toContain(
      '<html lang="en" data-status-serial="44" data-status-changed="2026-12-29T14:41:00.000Z" ' +
        'data-status-live="/live.json" data-status-zone="America/New_York">',
    );
    expect(incident).toMatch(/<div class="status-notice" data-status-notice="old" hidden>/);
    expect(incident).toMatch(/<div class="status-notice" data-status-notice="by-hand" hidden>/);
    expect(incident.match(/<span data-status-time><\/span>/g)).toHaveLength(2);
    expect(incident).toContain(
      '<p class="hidden-text" role="status" data-status-announce="Page updated."></p>',
    );
    expect(downtime).toContain(
      'data-status-starts="2027-01-13T10:00:00.000Z" data-status-ends="2027-01-13T10:30:00.000Z"',
    );
    expect(downtime).toMatch(/<span data-status-window="planned"><span class="state/);
    expect(downtime).toMatch(/<span data-status-window="now" hidden>.*Planned window now/);
    for (const page of [incident, downtime]) {
      const keys = [...page.matchAll(/data-status-key="([^"]*)"/g)].map(([, key]) => key);
      expect(new Set(keys).size).toBe(keys.length);
      expect(page.match(/<h1>/g)).toHaveLength(1);
      expect(page.match(/<main /g)).toHaveLength(1);
    }
  });

  it('lists downtime that is far away, and says when nothing is planned', () => {
    const calm = createGoodDayModel();

    expect(draw(calm)).toContain('Nothing in the next 7 days. Later:');
    expect(draw(calm)).toContain('<p>Sunday 10 January, 17:00 to 18:00</p>');
    expect(draw({ ...calm, events: [] })).toContain('Nothing is planned.');
    expect(draw({ ...calm, events: [] })).toContain('Nothing happened in these 14 days.');
    expect(draw(createDowntimeModel())).not.toContain('data-status-key="planned"');
  });

  it('leaves out a part shown only in trouble while it works, and all uptime a team does not show', () => {
    const calm = createGoodDayModel();
    const components = [
      createComponent('one', 'Hidden part', { isShownOnlyWhenDegraded: true }),
      createComponent('two', 'Plain part', { uptime: null }),
    ];
    const page = draw({ ...calm, components, events: [] });

    expect(page).not.toContain('Hidden part');
    expect(page).toContain('Plain part');
    expect(page).toContain('Larkmoor is working.');
    expect(page).not.toMatch(/uptime-|Uptime, last|No trouble/);
  });

  it('gives the same page for the same model, and draws models the schema allows', () => {
    const validate = new Ajv({ allowUnionTypes: true, strict: false }).compile(siteModelSchema);

    for (const create of [createGoodDayModel, createIncidentModel, createDowntimeModel]) {
      expect(validate(create())).toBe(true);
      expect(draw(create())).toBe(draw(create()));
    }
  });

  it('shows an incident without a part by its name', () => {
    const calm = createGoodDayModel();
    const page = draw({
      ...calm,
      events: [createEvent('odd', 'Some emails are late', '2026-12-28T14:12Z')],
    });

    expect(page).toContain('<h1>Some emails are late</h1>');
    expect(page).toContain('<p class="status-lede">All 7 components are working.</p>');
    expect(page).toContain('<dd class="figure">28 Dec, 09:12 EST</dd>');
  });
});
