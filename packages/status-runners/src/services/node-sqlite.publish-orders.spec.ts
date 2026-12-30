import { tryEveryOrder } from '@stainlex/status/test-support/publish-orders';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PageTruths, searchTimeoutMs } from './page-truths.spec-support.js';

const truths = new PageTruths();

beforeAll(() => truths.open());
afterAll(() => truths.close());

describe('two publishers of one page (F50, task 1736)', () => {
  it(
    'ends right for two publishers in every order of their writes',
    async () => {
      // Two servers on one database: the second one started by mistake, or a pass that outlived its lease.
      const { orders } = await tryEveryOrder({
        published: await truths.openTruth('It began', 1),
        first: await truths.openTruth('It is worse', 2),
        second: null,
        changed: await truths.openTruth('It is over soon', 3, true),
      });
      expect(orders).toBeGreaterThan(20_000_000_000);
    },
    searchTimeoutMs,
  );

  it(
    'ends right in every order for two publishers that do not agree',
    async () => {
      // Each has a database of its own, or none, as a person at the command line.
      const { orders } = await tryEveryOrder({
        published: await truths.openTruth('It began', 1),
        first: await truths.openTruth('It is worse', 2),
        second: await truths.openTruth('Told from a laptop', 2),
        changed: null,
      });
      expect(orders).toBeGreaterThan(400_000_000);
    },
    searchTimeoutMs,
  );
});
