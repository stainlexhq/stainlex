import { describe, expect, it } from 'vitest';

import { readMonitorLocation } from './location.function.js';

describe('readMonitorLocation', () => {
  it('reads STAINLEX_MONITOR_LOCATION', () => {
    expect(readMonitorLocation({ STAINLEX_MONITOR_LOCATION: 'eu-west' })).toBe('eu-west');
  });

  it('is default when the variable is unset or empty', () => {
    expect(readMonitorLocation({})).toBe('default');
    expect(readMonitorLocation({ STAINLEX_MONITOR_LOCATION: '' })).toBe('default');
  });
});
