import { tryEveryEmergencyOrder } from '@stainlex/status/test-support/emergency-orders';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PageTruths, searchTimeoutMs } from './page-truths.spec-support.js';

const truths = new PageTruths();

beforeAll(() => truths.open());
afterAll(() => truths.close());

describe('writing without the admin while somebody else publishes (F50, task 1738)', () => {
  it(
    'shows both incidents when two laptops write at once',
    async () => {
      const { orders } = await tryEveryEmergencyOrder({
        published: await truths.openTruth('It began', 1),
        admin: null,
      });
      expect(orders).toBeGreaterThan(700_000_000_000);
    },
    searchTimeoutMs,
  );

  it(
    'shows the incident and the change of the admin when both publish at once',
    async () => {
      const { orders } = await tryEveryEmergencyOrder({
        published: await truths.openTruth('It began', 1),
        admin: await truths.openTruth('It is worse', 2),
      });
      expect(orders).toBeGreaterThan(1_000_000_000_000_000);
    },
    searchTimeoutMs,
  );

  it(
    'never sends the open pages back when a laptop only publishes while the admin does',
    async () => {
      const { orders } = await tryEveryEmergencyOrder({
        published: await truths.openTruth('It began', 1),
        admin: await truths.openTruth('It is worse', 2),
        isOnlyPublishing: true,
      });
      expect(orders).toBeGreaterThan(3_000);
    },
    searchTimeoutMs,
  );
});
