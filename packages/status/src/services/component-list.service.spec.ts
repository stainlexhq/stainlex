import { describe, expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import {
  createGoodDayModel,
  createIncidentModel,
} from '../test-support/front-page-models.spec-support.js';
import { createComponent, createUptime } from '../test-support/site-model-parts.spec-support.js';
import { ComponentListService } from './component-list.service.js';
import { PageTimeService } from './page-time.service.js';
import { TroubleDaysService } from './trouble-days.service.js';
import { UptimeBarService } from './uptime-bar.service.js';

const time = new PageTimeService();
const troubleDays = new TroubleDaysService(time);
const list = new ComponentListService(time, new UptimeBarService(time), troubleDays);
const calm = createGoodDayModel();
const { degradedPerformance, majorOutage } = ComponentStatus;

/** @returns the panel with these parts and no group. */
function draw(components: ISiteComponent[]): string {
  return list.renderComponents({ ...calm, groups: calm.groups, components }).toString();
}

describe('ComponentListService, UptimeBarService and TroubleDaysService (F50, task 1733)', () => {
  it('draws one element for days next to each other, and says the days in a sentence', () => {
    const runs = [
      { firstDay: '2026-10-01', dayCount: 31, status: null },
      { firstDay: '2026-11-05', dayCount: 1, status: null },
      { firstDay: '2026-12-22', dayCount: 3, status: degradedPerformance },
      { firstDay: '2026-12-29', dayCount: 1, status: majorOutage },
    ];
    const page = draw([createComponent('a', 'A', { uptime: createUptime(99.999, runs) })]);

    expect(page).toContain(
      '<span class="uptime-bars" role="img" aria-label="A: 4 days with trouble in the last 90 days. ' +
        'No information before 1 November. No information about 1 day.">' +
        '<i class="day-0 days-31 is-unknown"></i><i class="day-35 is-unknown"></i>' +
        '<i class="day-82 days-3 state-degraded"></i><i class="day-89 state-major"></i></span>',
    );
    expect(page).toContain('<span class="figure">99.99%</span>');
  });

  it('says that nothing is known about a part, without a figure', () => {
    const runs = [{ firstDay: '2026-10-01', dayCount: 90, status: null }];
    const page = draw([createComponent('a', 'A', { uptime: createUptime(null, runs) })]);

    expect(page).toContain('aria-label="A: no information about the last 90 days."');
    expect(page).toContain('<li>Last 90 days: no information about A</li>');
    expect(page).not.toContain('<span class="figure">');
  });

  it('keeps the order of groups and of parts without one', () => {
    const page = draw([
      createComponent('a', 'A', { position: -1 }),
      createComponent('b', 'B', { groupId: 'payments' }),
      createComponent('c', 'C', { position: 1 }),
      createComponent('d', 'D', { position: 1 }),
      createComponent('e', 'E', { groupId: 'connections' }),
    ]);

    // "Your account" has no part to show, so it is not drawn.
    expect([...page.matchAll(/data-status-key="([^"]*)"/g)].map(([, key]) => key)).toEqual([
      'parts',
      'alone-after:start',
      'part:a',
      'group:payments',
      'parts-of:payments',
      'part:b',
      'alone-after:payments',
      'part:c',
      'part:d',
      'group:connections',
      'parts-of:connections',
      'part:e',
    ]);
  });

  it('shows what a group is under its name', () => {
    const [group] = calm.groups;
    const groups = group === undefined ? [] : [{ ...group, description: 'Cards & banks' }];
    const page = list.renderComponents({ ...calm, groups }).toString();

    expect(page).toContain('<h3>Payments <small>Cards &amp; banks</small></h3></summary>');
  });

  it('links a day to its incident, and names three parts at most', () => {
    const incident = createIncidentModel();
    const lines = troubleDays.listDays(incident, incident.components).join('');
    const failing = Array.from({ length: 5 }, (_, index) =>
      createComponent(`p${index}`, `P${index}`, {
        uptime: createUptime(99, [{ firstDay: '2026-12-01', dayCount: 1, status: majorOutage }]),
      }),
    );

    expect(lines).toContain(
      '<li>Today: <a href="/incidents/card-payments">Payments API, partial outage; ' +
        'Webhooks, degraded performance</a></li>',
    );
    expect(troubleDays.listDays({ ...calm, events: [] }, failing).join('')).toBe(
      '<li>1 December: P0, major outage; P1, major outage; P2, major outage and 2 more</li>\n',
    );
  });
});
