import { describe, expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import { OverallStatusService } from './overall-status.service.js';

const {
  operational: works,
  underMaintenance: maintained,
  degradedPerformance: degraded,
  partialOutage: partial,
  majorOutage: major,
} = ComponentStatus;

describe('OverallStatusService (F50, task 1724)', () => {
  const service = new OverallStatusService();

  // The rows of raw 15 §2.2 in their order, with the text under maintenance that was seen (raw 18 §2).
  // Each also holds what a later row looks for, so the order decides.
  it('gives the overall status in the documented order', () => {
    const rows: Array<[ComponentStatus[], string]> = [
      [[works, works], 'All Systems Operational'],
      [[major, major], 'Major System Outage'],
      [[partial, partial], 'Partial System Outage'],
      [[major, partial, degraded, maintained, works], 'Partial System Outage'],
      [[partial, degraded, maintained, works], 'Minor Service Outage'],
      [[degraded, degraded], 'Degraded System Service'],
      [[degraded, maintained, works], 'Partially Degraded Service'],
      [[maintained, works], 'Service Under Maintenance'],
      [[maintained, maintained], 'Service Under Maintenance'],
    ];

    for (const [statuses, text] of rows) {
      expect(service.resolveOverallStatus(statuses), statuses.join()).toBe(text);
      expect(service.resolveOverallStatus(statuses.toReversed()), statuses.join()).toBe(text);
    }
  });

  it.each([
    [works, 'All Systems Operational'],
    [maintained, 'Service Under Maintenance'],
    [degraded, 'Partially Degraded Service'],
    [partial, 'Partial System Outage'],
    [major, 'Major System Outage'],
  ])('follows the only component when it is %s', (status, text) => {
    expect(service.resolveOverallStatus([status])).toBe(text);
  });

  it('is operational without components', () => {
    expect(service.resolveOverallStatus([])).toBe('All Systems Operational');
  });
});
