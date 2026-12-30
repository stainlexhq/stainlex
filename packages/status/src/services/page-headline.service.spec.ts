import { describe, expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IPageHeadline } from '../interfaces/i-page-headline.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import {
  createDowntimeModel,
  createGoodDayModel,
  createIncidentModel,
} from '../test-support/front-page-models.spec-support.js';
import {
  createComponent,
  createDowntime,
  createEvent,
} from '../test-support/site-model-parts.spec-support.js';
import { HubHeadlineService } from './hub-headline.service.js';
import { PageEventsService } from './page-events.service.js';
import { PageHeadlineService } from './page-headline.service.js';
import { PageTimeService } from './page-time.service.js';

const time = new PageTimeService();
const events = new PageEventsService(time);
const headlines = new PageHeadlineService(time, new HubHeadlineService(time));
const {
  degradedPerformance: degraded,
  majorOutage: major,
  operational: ok,
  partialOutage: partial,
  underMaintenance: maintenance,
} = ComponentStatus;

/** @returns the headline with its highlighted phrase in brackets, and the line under it. */
function read(model: ISiteModel): [string, string | undefined, IPageHeadline['state']] {
  const headline = headlines.resolveHeadline(model, events.sortEvents(model));
  const { after, before, highlighted, lede, state } = headline;
  const phrase = highlighted === '' ? '' : `[${highlighted}]`;
  return [`${before}${phrase}${after}`, lede?.toString().replaceAll(/<\/?b>/g, ''), state];
}

/** @returns a page without events whose parts A, B, C and so on show these statuses. */
function withStatuses(...statuses: ComponentStatus[]): ISiteModel {
  const components = statuses.map((shownStatus, position) =>
    createComponent(`part-${position}`, String.fromCharCode(65 + position), { shownStatus }),
  );
  return { ...createGoodDayModel(), components, events: [] };
}

describe('PageHeadlineService (F50, task 1733, look §5)', () => {
  it.each([
    [[ok, ok], 'All systems [operational]', 'All 2 components of Larkmoor are working.', 'ok'],
    [[ok], 'All systems [operational]', 'Larkmoor is working.', 'ok'],
    [[], 'All systems [operational]', undefined, 'ok'],
    [[partial, ok, ok], 'A: [partial outage]', 'The other 2 components are working.', 'partial'],
    [[ok, partial], 'B: [partial outage]', 'The other component is working.', 'partial'],
    [[major], 'A: [major outage]', undefined, 'major'],
    [
      [degraded, major, ok],
      'B and one more component are [affected]',
      'B: major outage. A: degraded performance. The other component is working.',
      'major',
    ],
    [
      [degraded, degraded, partial, major, partial, ok],
      'D and 4 more components are [affected]',
      'D: major outage. C: partial outage. E: partial outage, and 2 more. The other component is working.',
      'major',
    ],
    [
      [degraded, degraded, degraded],
      'All 3 components are [affected]',
      'A: degraded performance. B: degraded performance. C: degraded performance.',
      'degraded',
    ],
    [
      [degraded, maintenance, ok],
      'A: [degraded performance]',
      'A: degraded performance. B: under maintenance. The other component is working.',
      'degraded',
    ],
    [
      [maintenance, maintenance, ok],
      '[Planned maintenance]: A and one more component',
      'The other component is working.',
      'maintenance',
    ],
  ] as const)('says what is affected when the parts are %j', (statuses, title, lede, state) => {
    expect(read(withStatuses(...statuses))).toEqual([title, lede, state]);
  });

  it('puts an incident before downtime, and names downtime by its part', () => {
    const downtime = createDowntimeModel();
    const incident = createEvent('odd', 'Some emails are late', '2027-01-10T21:00Z');

    expect(read(downtime)).toEqual([
      '[Planned maintenance]: Payments API',
      'Planned work until 18:00. The other 6 components are working.',
      'maintenance',
    ]);
    expect(read({ ...downtime, events: [incident, ...downtime.events] })[0]).toBe(
      'Some emails are late',
    );
  });

  it('gives the facts of an incident, of downtime and of a good day', () => {
    const readFacts = (model: ISiteModel): string[] =>
      headlines
        .resolveHeadline(model, events.sortEvents(model))
        .facts.map(({ label, value }) => `${label} ${value}`);
    const calm = createGoodDayModel();
    const overnight = createDowntime('late', 'Late work', [
      '2026-12-29T22:00Z',
      '2026-12-30T07:00Z',
    ]);

    expect(readFacts(createIncidentModel())).toEqual([
      'Started 09:12 EST',
      'Last update 09:41 EST',
      'Impact Minor',
    ]);
    expect(readFacts(createDowntimeModel())).toEqual(['Started 17:00 EST', 'Ends 18:00 EST']);
    expect(readFacts(calm)).toEqual(['Last trouble 22 Dec', 'Next maintenance 10 Jan']);
    expect(readFacts({ ...calm, events: [overnight] })).toEqual([
      'Last trouble 22 Dec',
      'Next maintenance 29 Dec',
    ]);
  });
});
