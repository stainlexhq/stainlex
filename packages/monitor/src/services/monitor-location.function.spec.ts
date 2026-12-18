import { describe, expect, it } from 'vitest';

import { MonitorLocationInvalidException } from '../exceptions/monitor-location-invalid.exception.js';
import { requireMonitorLocation } from './monitor-location.function.js';

describe('requireMonitorLocation', () => {
  it('refuses a location outside the pattern', () => {
    for (const location of ['', 'EU-West', '-eu', 'eu west', 'eu_west', 'a'.repeat(33)]) {
      expect(() => requireMonitorLocation(location), location).toThrow(
        MonitorLocationInvalidException,
      );
    }
  });

  it('keeps a location inside the pattern', () => {
    for (const location of ['default', 'eu-west-1', '0', 'a'.repeat(32)]) {
      expect(requireMonitorLocation(location)).toBe(location);
    }
  });
});
