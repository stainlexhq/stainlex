import { describe, expect, it } from 'vitest';

import { toPageTitle, toServiceName } from './page-name.function.js';

describe('the name of the page (F50)', () => {
  it.each([
    ['Larkmoor', 'Larkmoor status', 'Larkmoor'],
    ['Larkmoor status', 'Larkmoor status', 'Larkmoor'],
    ['Larkmoor  Status \t Page', 'Larkmoor  Status \t Page', 'Larkmoor'],
    ['Larkmoor status status', 'Larkmoor status status', 'Larkmoor status'],
    ['Larkmoor statuspage', 'Larkmoor statuspage status', 'Larkmoor statuspage'],
    ['Larkmoor page', 'Larkmoor page status', 'Larkmoor page'],
    ['Larkmoor status ', 'Larkmoor status  status', 'Larkmoor status '],
    ['Prostatus', 'Prostatus status', 'Prostatus'],
    ['status page', 'status page status', 'status page'],
    ['', ' status', ''],
  ])('reads "%s"', (name, title, serviceName) => {
    expect(toPageTitle(name)).toBe(title);
    expect(toServiceName(name)).toBe(serviceName);
  });

  it.each([
    ['tabs', `a${'\t'.repeat(100_000)}b`],
    ['tabs before the last word', `a status${'\t'.repeat(100_000)}pages`],
  ])('takes no longer for a name with many %s', (_what, name) => {
    const startedAt = performance.now();

    expect(toServiceName(name)).toBe(name);
    expect(toPageTitle(name)).toBe(`${name} status`);
    expect(performance.now() - startedAt).toBeLessThan(500);
  });
});
