import { describe, expect, it } from 'vitest';

import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { createStatusPageServices } from '../status-page.module.js';
import { readApiV2Files } from '../test-support/api-v2-files.spec-support.js';
import {
  createGoodDayModel,
  createIncidentModel,
  exampleAssets,
} from '../test-support/front-page-models.spec-support.js';
import { createHubModel, hubModels, toHubMoment } from '../test-support/hub-models.spec-support.js';
import { toPlainText } from '../test-support/plain-text.spec-support.js';
import {
  createDowntime,
  createEvent,
  createLinkedPage,
} from '../test-support/site-model-parts.spec-support.js';

const { frontPage } = createStatusPageServices();
const { degraded, majorOutage, openIncident, operational, partialOutage, underMaintenance } =
  LinkedPageState;
const { unknown } = LinkedPageState;

/** What a reader sees on top of a page. */
interface ITop {
  title: string;
  lede: string | undefined;
  tone: string | undefined;
  facts: string[];
}

/** @returns some HTML as text, the highlighted phrase in brackets, as it is while somebody confirms the page. */
function toShownText(html: string | undefined): string | undefined {
  const shown = html
    ?.replaceAll(/<span class="highlight">(.*?)<\/span>/g, '[$1]')
    .replaceAll(/<span data-status-when="old" hidden>.*?<\/span>/g, '');
  return shown === undefined ? undefined : toPlainText(shown).trim();
}

/** @returns the top of a page. */
function read(model: ISiteModel): ITop {
  const page = frontPage.renderFrontPage(model, exampleAssets).toString();
  const [hero = ''] = /<section class="status-hero[^]*?<\/section>/.exec(page) ?? [];
  return {
    title: toShownText(/<h1>(.*?)<\/h1>/.exec(hero)?.[1]) ?? '',
    lede: toShownText(/<p class="status-lede">(.*?)<\/p>/.exec(hero)?.[1]),
    tone: /status-hero is-(\w+)/.exec(hero)?.[1],
    facts: [...hero.matchAll(/<dt>(.*?)<\/dt><dd[^>]*>(.*?)<\/dd>/g)].map(
      ([, label = '', value = '']) => `${label} ${value}`,
    ),
  };
}

/** @returns the lines A, B, C and so on in these states, each since a minute later than the one before. */
function createLines(...states: ReadonlyArray<LinkedPageState | null>): ISiteLinkedPage[] {
  return states.map((state, position) =>
    createLinkedPage(`line-${String(position)}`, {
      ...{ name: String.fromCharCode(65 + position), position, state },
      sinceMs: state === null ? null : toHubMoment(`14:0${String(position)}`),
      stateBefore: state === unknown ? operational : null,
    }),
  );
}

/** @returns a hub with these states. */
function createHub(...states: ReadonlyArray<LinkedPageState | null>): ISiteModel {
  return createHubModel(createLines(...states));
}

/** @returns every list of this many states, links without a state among them. */
function listMixes(length: number): Array<Array<LinkedPageState | null>> {
  if (length === 0) return [[]];
  const states = [null, ...Object.values(LinkedPageState)];
  return listMixes(length - 1).flatMap((mix) => states.map((state) => [...mix, state]));
}

describe('HubHeadlineService (F50, task 1856, hub design H6)', () => {
  it('says all only when every page was read and is well', () => {
    const mixes = [1, 2, 3].flatMap(listMixes);
    expect(mixes).toHaveLength(8 + 64 + 512);

    for (const mix of mixes) {
      const { lede = '', title, tone } = read(createHub(...mix));
      const readStates = mix.filter((state) => state !== null);
      const isAllWell = readStates.length > 0 && readStates.every((one) => one === operational);
      const name = mix.join(', ');
      expect(title === 'All systems [operational]', name).toBe(isAllWell);
      expect(tone === 'ok', name).toBe(isAllWell);
      // A link without a state is not known to be well, so "all of the pages below" would say too much.
      expect(/\ball\b/i.test(`${isAllWell ? '' : title} ${lede}`), name).toBe(
        isAllWell && mix.length > 1 && readStates.length === mix.length,
      );
      if (readStates.includes(unknown)) {
        expect(`${title} ${lede}`, name).toMatch(/answer|No status page below has been read/);
      }
    }
  });

  it('claims nothing on a page of links alone', () => {
    const hub = createHub(null, null);

    expect(read(hub)).toEqual({
      title: 'Status pages of Larkmoor',
      lede: 'This page has no state of its own. Open one to see how it is.',
      tone: undefined,
      facts: [],
    });
    const page = frontPage.renderFrontPage(hub, exampleAssets).toString();
    expect(page).not.toMatch(/Read from each page|Each line repeats|report no trouble/);
    expect(readApiV2Files(hub).get('status')?.status?.description).toBe(
      'This page has no state of its own.',
    );
  });

  it('names the worst first and counts the rest', () => {
    expect(read(hubModels['hub-trouble']())).toEqual({
      title: 'Larkmoor Payouts and one more are [affected]',
      lede: 'Larkmoor Payouts: partial outage. Larkmoor Ledger: degraded performance. Larkmoor Terminal does not answer. The other 20 report no trouble.',
      tone: 'partial',
      facts: ['Since 13:48'],
    });
    expect(read(hubModels['hub-many']())).toEqual({
      title: 'Haverstock Claims and one more are [affected]',
      lede: 'Haverstock Claims: major outage. Haverstock Delivery: degraded performance. Haverstock Webhooks: under maintenance. The other 36 report no trouble.',
      tone: 'major',
      facts: ['Since 11:26'],
    });
    expect(
      read(createHub(openIncident, degraded, openIncident, majorOutage, partialOutage, unknown)),
    ).toEqual({
      title: 'D and 4 more are [affected]',
      lede: 'D: major outage. E: partial outage. B: degraded performance, and 2 more. F does not answer.',
      tone: 'major',
      facts: ['Since 14:00'],
    });
  });

  it.each([
    [[operational, partialOutage], 'B: [partial outage]', 'The other one reports no trouble.'],
    [[openIncident], 'A: [open incident]', undefined],
    [
      [degraded, unknown, operational, operational],
      'A: [degraded performance]',
      'B does not answer. The other 2 report no trouble.',
    ],
    [
      [operational, unknown, operational],
      '2 of 3 [operational]',
      'B has not answered since 14:01. The other 2 report no trouble.',
    ],
    [
      [operational, unknown, unknown, unknown],
      '1 of 4 [operational]',
      'B and 2 more do not answer. The other one reports no trouble.',
    ],
    [
      [unknown, unknown, null],
      'No [current information]',
      'No status page below has been read since 14:01. Open one to see how it is.',
    ],
    [
      [operational, underMaintenance],
      '[Planned maintenance]: B',
      'The other one reports no trouble.',
    ],
    [
      [underMaintenance, underMaintenance, underMaintenance],
      '[Planned maintenance]: A and 2 more',
      undefined,
    ],
    [[underMaintenance, unknown], '[Planned maintenance]: A', 'B has not answered since 14:01.'],
    [
      [operational, unknown, underMaintenance],
      '1 of 3 [operational]',
      'C: under maintenance. B has not answered since 14:01. The other one reports no trouble.',
    ],
    [
      [operational, operational],
      'All systems [operational]',
      'All 2 status pages below report no trouble.',
    ],
    [[operational], 'All systems [operational]', 'The status page below reports no trouble.'],
    [
      [operational, operational, null],
      'All systems [operational]',
      '2 status pages below report no trouble.',
    ],
  ])('says how the pages are when their states are %j', (states, title, lede) => {
    const top = read(createHub(...states));

    expect([top.title, top.lede]).toEqual([title, lede]);
  });

  it('names a day that is not today, and says so when a page never answered', () => {
    const silent = createLinkedPage('a', {
      ...{ name: 'A', state: unknown, sinceMs: Date.parse('2026-12-28T09:12Z') },
    });
    const never = createLinkedPage('b', { name: 'B', state: unknown, sinceMs: null });

    expect(read(createHubModel([silent, ...createLines(operational)])).lede).toBe(
      'A has not answered since 28 Dec, 09:12. The other one reports no trouble.',
    );
    expect(read(createHubModel([never])).lede).toBe(
      'No status page below has been read yet. Open one to see how it is.',
    );
  });

  it("puts the hub's own incident first, and the list under it", () => {
    expect(read(hubModels['hub-by-hand']())).toEqual({
      title: 'Our status system is down',
      lede: 'No status page below has been read since 14:04. Open one to see how it is.',
      tone: 'degraded',
      facts: ['Started 14:05 GMT', 'Last update 14:20 GMT', 'Impact Minor'],
    });
    const incident = createEvent('own', 'Our feeds are late', '2026-12-30T14:00Z');
    const readLede = (...states: ReadonlyArray<LinkedPageState | null>): string | undefined =>
      read({ ...createHub(...states), events: [incident] }).lede;
    expect(readLede(partialOutage, operational)).toBe(
      'A: partial outage. The other one reports no trouble.',
    );
    expect(readLede(operational, operational)).toBe('All 2 status pages below report no trouble.');
    expect(readLede(null)).toBe('This page has no state of its own. Open one to see how it is.');
  });

  it("names the hub's own running downtime only while the list has no news", () => {
    const work = createDowntime(
      'own',
      'Move of this page',
      ['2026-12-30T14:00Z', '2026-12-30T15:00Z'],
      { state: PublicEventState.inProgress },
    );
    const readBoth = (...states: LinkedPageState[]): Array<string | undefined> => {
      const { lede, title } = read({ ...createHub(...states), events: [work] });
      return [title, lede];
    };

    expect(readBoth(operational, operational)).toEqual([
      '[Planned maintenance]: Move of this page',
      'Planned work until 15:00. All 2 status pages below report no trouble.',
    ]);
    expect(readBoth(operational, partialOutage)[0]).toBe('B: [partial outage]');
    expect(readBoth(operational, unknown)[0]).toBe('1 of 2 [operational]');
  });

  it('keeps the headline about the components when there are some, and names the supplier in trouble', () => {
    const calm = createGoodDayModel();
    const sentence = 'Coastline Mail, a service listed below, reports a partial outage';

    expect(read(hubModels['page-suppliers']())).toEqual({
      ...read(calm),
      lede: `All 7 components of Larkmoor are working. ${sentence}.`,
    });
    const { linkedPages } = hubModels['page-suppliers']();
    const inTrouble = createIncidentModel();
    expect(read({ ...inTrouble, linkedPages })).toEqual({
      ...read(inTrouble),
      lede: `${read(inTrouble).lede ?? ''} ${sentence}.`,
    });
    const more = createLines(openIncident, majorOutage, degraded);
    expect(read({ ...calm, linkedPages: more }).lede).toBe(
      'All 7 components of Larkmoor are working. B, a service listed below, reports a major outage, and 2 more report trouble.',
    );
    for (const state of [operational, unknown, underMaintenance, null]) {
      expect(read({ ...calm, linkedPages: createLines(state) })).toEqual(read(calm));
    }
  });

  it('gives /api/v2 the headline of a hub as plain text', () => {
    const readDescription = (model: ISiteModel): string | undefined =>
      readApiV2Files(model).get('summary')?.status?.description;

    expect(readDescription(hubModels['hub-ok']())).toBe('All systems operational');
    expect(readDescription(hubModels['hub-unknown']())).toBe('22 of 23 operational');
    expect(readDescription(hubModels['hub-by-hand']())).toBe('Our status system is down');
    expect(readDescription(hubModels['page-suppliers']())).toBe('All Systems Operational');
  });
});
