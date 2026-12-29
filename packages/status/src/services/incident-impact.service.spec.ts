import { describe, expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentImpactService } from './incident-impact.service.js';

const {
  operational,
  underMaintenance: planned,
  degradedPerformance: slow,
  partialOutage: partial,
  majorOutage: down,
} = ComponentStatus;

describe('IncidentImpactService (F50, task 1725)', () => {
  // Statuspage's rules in their order: raw 15 §3.2, retrieved 2026-12-28.
  it('works out the impact as Statuspage documents it', () => {
    const cases: ReadonlyArray<readonly [readonly ComponentStatus[], string]> = [
      [[], 'none'],
      [[operational, operational], 'none'],
      [[down], 'critical'],
      [[down, down], 'critical'],
      [[partial], 'major'],
      [[partial, partial], 'major'],
      [[down, operational], 'major'],
      [[partial, down], 'major'],
      [[partial, operational], 'minor'],
      [[partial, slow], 'minor'],
      [[slow], 'minor'],
      [[slow, planned], 'minor'],
      [[planned], 'maintenance'],
      [[planned, operational], 'maintenance'],
    ];
    const service = new IncidentImpactService();

    for (const [statuses, impact] of cases) {
      expect(service.resolveImpact(statuses), statuses.join(', ')).toBe(impact);
    }
  });
});
