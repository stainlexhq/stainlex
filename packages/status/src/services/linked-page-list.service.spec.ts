import { gzipSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { createStatusPageServices } from '../status-page.module.js';
import {
  createGoodDayModel,
  exampleAssets,
} from '../test-support/front-page-models.spec-support.js';
import { createHubModel, hubModels, toHubMoment } from '../test-support/hub-models.spec-support.js';
import { createDowntime, createLinkedPage } from '../test-support/site-model-parts.spec-support.js';

const { assets, frontPage } = createStatusPageServices();
const { operational, partialOutage, underMaintenance, unknown } = LinkedPageState;

/** @returns the page as text. */
function draw(model: ISiteModel): string {
  return frontPage.renderFrontPage(model, exampleAssets).toString();
}

/** @returns what a reader sees of some HTML while somebody confirms the page. */
function toShownText(html: string): string {
  return html
    .replaceAll(/<span class="state [^>]* hidden>.*?<\/svg>[^<]*<\/span>/g, '')
    .replaceAll(/<[^>]*>/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/** @returns the panel with the list. */
function readPanel(page: string): string {
  return /<section class="panel" data-status-key="linked"[^]*?<\/section>/.exec(page)?.[0] ?? '';
}

/** @returns each line as its reader sees it. */
function readLines(page: string): string[] {
  return [...page.matchAll(/<li class="part linked-page[^]*?<\/li>/g)].map(([line]) =>
    toShownText(line),
  );
}

/** @returns each group: whether it is open, and its name with its sum. */
function readGroups(page: string): Array<[boolean, string]> {
  const groups = readPanel(page).matchAll(
    /<details class="part-group"[^>]*?( open)?><summary>(.*?)<\/summary>/g,
  );
  return [...groups].map(([, open, summary = '']) => [open !== undefined, toShownText(summary)]);
}

describe('LinkedPageListService (F50, task 1856, hub design H6)', () => {
  it('opens a group with trouble on a long list and says the sum of a closed one', () => {
    expect(readGroups(draw(hubModels['hub-many']()))).toEqual([
      [false, 'Payments All operational'],
      [false, 'Banking All operational'],
      [true, 'Insurance 1 of 5 affected'],
      [true, 'Shops 1 of 7 affected'],
      [true, 'Developers 1 of 7 under maintenance'],
      [false, 'Company 6 operational'],
    ]);
    // Up to 30 lines every group is open, and its lines say it all.
    expect(readGroups(draw(hubModels['hub-ok']()))).toEqual([
      [true, 'Take payments'],
      [true, 'Move money'],
      [true, 'Run your business'],
      [true, 'Everything else'],
    ]);
  });

  it('never says that a group is well while one of it is not known', () => {
    const lines = Array.from({ length: 33 }, (_, position) =>
      createLinkedPage(`line-${String(position)}`, {
        ...{ position, groupName: ['One', 'Two', 'Three'][position % 3] ?? null },
        ...(position === 0 || position % 3 === 1 ? { state: unknown } : {}),
        ...(position % 3 === 2 ? { state: null, sinceMs: null } : {}),
      }),
    );

    expect(readGroups(draw(createHubModel(lines)))).toEqual([
      [true, 'One No information about 1 of 11'],
      [true, 'Two No information'],
      [false, 'Three'],
    ]);
  });

  it('says of each line what is known and since when', () => {
    const page = draw(hubModels['hub-trouble']());
    const lines = readLines(page);

    expect(lines).toHaveLength(23);
    expect(lines.filter((line) => !line.endsWith('Operational'))).toEqual([
      'Larkmoor Terminal No answer since 14:02. Before that: operational No information',
      'Larkmoor Payouts Since 13:48 Partial outage',
      'Larkmoor Ledger Since 14:05 Degraded performance',
    ]);
    expect(readLines(draw(hubModels['hub-many']()))).toEqual(
      expect.arrayContaining([
        'Haverstock Webhooks Planned work Under maintenance',
        'Haverstock Investors Status only on its own page',
      ]),
    );
    expect(page).toContain(
      '<a href="https://larkmoor-payouts.example.com" rel="noreferrer">Larkmoor Payouts</a>',
    );
    expect(page).toContain(
      '<img class="linked-logo" src="/assets/7.svg" width="24" height="24" alt="">',
    );
    expect(toShownText(readPanel(page))).toContain('Read from each page once a minute');
  });

  it('says the time once when no page answers', () => {
    const page = draw(hubModels['hub-by-hand']());
    const lines = readLines(page);

    expect(toShownText(readPanel(page))).toMatch(/^Products Not read since 14:04 /);
    expect(page).not.toMatch(/No answer since|once a minute/);
    expect(lines[0]).toBe('Larkmoor Checkout No information');
    expect(lines.every((line) => line.endsWith(' No information'))).toBe(true);

    const neverRead = hubModels['hub-by-hand']().linkedPages.map((line) => ({
      ...line,
      ...{ sinceMs: null, stateBefore: null },
    }));
    expect(toShownText(readPanel(draw(createHubModel(neverRead))))).toContain('Not read yet');
  });

  it('puts a group where its first line stands, and a line without one where the team put it', () => {
    const place = (name: string, groupName: string | null, position: number): ISiteLinkedPage =>
      createLinkedPage(name, { groupName, position });
    const page = draw(
      createHubModel([
        place('one', null, 0),
        place('two', 'Group', 1),
        place('three', null, 2),
        place('four', null, 3),
        place('five', 'Group', 4),
      ]),
    );

    expect(readLines(page).map((line) => line.split(' ')[0])).toEqual([
      ...['one', 'two', 'five', 'three', 'four'],
    ]);
    expect(page.match(/<ul class="linked-list"/g)).toHaveLength(3);
    expect(page).toMatch(/<h3 class="part-name"><a [^>]*>one</);
    expect(page).toMatch(/<h4 class="part-name"><a [^>]*>two</);
    const keys = [...page.matchAll(/data-status-key="([^"]*)"/g)].map(([, key]) => key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('carries what the script shows once the page is out of date, for each state that was read', () => {
    const page = draw(hubModels['hub-many']());
    const [line = ''] = /<li class="part linked-page has-news[^]*?<\/li>/.exec(page) ?? [];

    expect(line).toMatch(/<span class="state state-major" data-status-when="current">/);
    expect(line).toMatch(/<span class="state state-unknown" data-status-when="old" hidden>/);
    expect(line).toMatch(/<small data-status-when="current">Since 11:26<\/small>/);
    // 39 lines, 6 sums, the headline and the line under it.
    expect(page.match(/data-status-when="old" hidden/g)).toHaveLength(39 + 6 + 2);
    // Nothing is taken from a line that has no state, or says already that nothing is known.
    const quiet = createLinkedPage('quiet', { state: unknown, stateBefore: operational });
    const link = createLinkedPage('link', { state: null, sinceMs: null });
    expect(draw(createHubModel([quiet, link]))).not.toContain('data-status-when="old"');
  });

  it('escapes hostile names, and opens no address that is not a page', () => {
    const name = `"><img src=x onerror=alert(1)>'&`;
    const hostile = { name, groupName: name, url: 'javascript:alert(1)', logoKey: name };
    const hub = createHubModel([createLinkedPage('bad', hostile)]);
    const page = draw({ ...hub, page: { ...hub.page, linkedPagesTitle: name } });

    expect(readLines(page)[0]).toContain('onerror');
    expect(page).not.toContain('<img src=x');
    expect(page).not.toContain('javascript:');
  });

  it('has a title of its own without one of the team, and no logo of the store in a preview', () => {
    const hub = createHubModel([createLinkedPage('one', { logoKey: 'assets/1.svg' })]);
    const model = { ...hub, page: { ...hub.page, linkedPagesTitle: null } };

    expect(draw(model)).toContain('<h2 class="panel-title" id="linked">Status pages</h2>');
    const preview = frontPage.renderFrontPage(model, assets.createInlineAssets(model.page));
    expect(preview.toString()).toContain('class="part linked-page"');
    expect(preview.toString()).not.toContain('class="linked-logo"');
  });

  it('says that nothing is planned on no hub', () => {
    const hub = hubModels['hub-ok']();
    const quiet = draw({ ...hub, events: [] });
    const own = 'Only news of this page. What happened at a product is on its own page.';

    expect(quiet).not.toMatch(/Nothing is planned|Nothing happened|Nothing else happened/);
    expect(quiet).not.toContain('data-status-key="planned"');
    expect(quiet).toContain(`<p class="panel-body small muted">${own}</p>`);
    expect(draw(hub)).toContain(`<p class="panel-footer">${own}</p>`);
    expect(quiet).not.toContain('>Uptime</a>');
    const later = createDowntime('later', 'Move', ['2027-01-20T10:00Z', '2027-01-20T11:00Z']);
    const planned = draw({ ...hub, events: [later] });
    expect(planned).toContain('<p>Wednesday 20 January, 10:00 to 11:00</p>');
    expect(planned).not.toContain('Nothing in the next 7 days');

    const withComponents = draw({ ...hubModels['page-suppliers'](), events: [] });
    expect(withComponents).toContain('Nothing is planned.');
    expect(withComponents).toContain('Nothing happened in these 14 days.');
    expect(withComponents).toContain('>Uptime</a>');
  });

  it('stands after the components, and changes nothing on a page without a list', () => {
    const page = draw(hubModels['page-suppliers']());
    const places = ['parts', 'linked', 'planned', 'past'].map((key) =>
      page.indexOf(` data-status-key="${key}"`),
    );

    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((one, other) => one - other));
    expect(draw(createGoodDayModel())).not.toMatch(/linked|data-status-when/);
  });

  it('stays under 60 KB with a hundred pages', () => {
    const states = [partialOutage, underMaintenance, unknown, operational, operational];
    const lines = Array.from({ length: 100 }, (_, position) =>
      createLinkedPage(`page${String(position).padStart(8, '0')}`, {
        ...{ position, name: `Haverstock Payments ${String(position)}` },
        url: `https://status.payments-${String(position)}.example.com`,
        groupName: `Region ${String(Math.floor(position / 10))}`,
        logoKey: `assets/${String(position).padStart(32, '0')}.png`,
        state: states[position % states.length] ?? operational,
        ...{ sinceMs: toHubMoment('14:02'), stateBefore: operational },
      }),
    );
    const hub = createHubModel(lines);
    const page = draw({
      ...hub,
      page: { ...hub.page, subscriberUrl: 'https://status-mail.example.net' },
    });

    expect(readLines(page)).toHaveLength(100);
    // As for the front page's own budget (look guide §10), it is about what a reader downloads. Before it is compressed a line
    // with news weighs up to 900 bytes, since its state stands there twice.
    expect(gzipSync(page).length).toBeLessThan(60_000);
    expect(Buffer.byteLength(page)).toBeLessThan(90_000);
  });
});
