import { fileURLToPath } from 'node:url';

import { editionRegistry } from '@stainlex/config';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { createConformanceModule } from '../conformance.module.js';
import { gapToleranceAboveMs, gapToleranceBelowMs } from '../constants/gap-tolerance.constant.js';
import type { IDivergence } from '../interfaces/i-divergence.js';
import type { ILoadedScenario } from '../interfaces/i-loaded-scenario.js';

const shippedScenariosRoot = fileURLToPath(new URL('../../scenarios/', import.meta.url));
const shippedFixturesRoot = fileURLToPath(new URL('../../fixtures/', import.meta.url));
const goEditions = editionRegistry
  .filter(({ scope }) => scope === 'go')
  .map(({ edition }) => edition);
const { scenarioLoaderService } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  // This spec runs no driver; a scenario run would reject.
  { run: () => Promise.reject(new Error('this spec runs no driver')) },
);

/**
 * Loads the shipped scenarios and returns one.
 *
 * @param key - `<row>/<id>`.
 * @returns the loaded scenario.
 */
async function loadShipped(key: string): Promise<ILoadedScenario> {
  const loaded = await scenarioLoaderService.loadAll(
    shippedScenariosRoot,
    shippedFixturesRoot,
    new Map([
      ['go', { buildVariants: ['v1', 'v2'], runVariants: ['default'] }],
      ['typescript', { buildVariants: ['default'], runVariants: ['default'] }],
    ]),
  );
  const found = loaded.find(({ row, id }) => `${row}/${id}` === key);
  return found ?? expect.unreachable(`no shipped scenario ${key}`);
}

/**
 * Finds a scenario's one `go` divergence.
 *
 * @param scenario - the loaded scenario.
 * @returns its `go` divergence.
 */
function goDivergenceOf({ scenario }: ILoadedScenario): IDivergence {
  const divergences = scenario.divergences.filter(({ target }) => target === 'go');
  expect(divergences).toHaveLength(1);
  return divergences[0] ?? expect.unreachable('no go divergence');
}

describe('the Go divergences of the shipped scenarios (M5b task 462)', () => {
  it('there are five Go editions, and f12-acceptance-3 diverges under all of them', async () => {
    expect(goEditions).toHaveLength(5);

    const divergence = goDivergenceOf(await loadShipped('retries/f12-acceptance-3'));

    expect(divergence.editions).toEqual(goEditions);
    expect(divergence.timeoutMs).toBe(90_000);
  });

  it('its second 429 carries retry-after 61, and its directed gap band is 60 975 to 61 250 ms', async () => {
    const divergence = goDivergenceOf(await loadShipped('retries/f12-acceptance-3'));
    const second = divergence.routes?.[0]?.responses[2];
    const gap = divergence.expect.gaps?.[1];

    expect(second).toMatchObject({ status: 429, headers: { 'retry-after': '61' } });
    expect(gap).toEqual({ from: 2, to: 3, kind: 'directed', baseMs: 61_000 });
    expect([61_000 - gapToleranceBelowMs, 61_000 + gapToleranceAboveMs]).toEqual([60_975, 61_250]);
    expect(divergence.expect.gaps?.[0]).toEqual({ from: 0, to: 1, kind: 'directed', baseMs: 1500 });
  });

  it.each([
    'escapeHatches/f18-acceptance-4',
    'escapeHatches/f18-log-query-api-key',
    'escapeHatches/f18-log-oauth-token-request',
  ])('%s diverges for Go under every Go edition with an absent-only log', async (key) => {
    const loaded = await loadShipped(key);
    const divergence = goDivergenceOf(loaded);

    expect(divergence.editions).toEqual(goEditions);
    expect(divergence.expect.requests).toEqual(loaded.scenario.expect.requests);
    expect(divergence.expect.outcomes).toEqual(loaded.scenario.expect.outcomes);
    expect(divergence.expect.logs?.present).toBeUndefined();
    expect(divergence.expect.logs?.absent).toEqual(loaded.scenario.expect.logs?.absent);
  });

  it('f12-acceptance-5 diverges for Go under every Go edition: the Go retry key, the rest as the scenario', async () => {
    const loaded = await loadShipped('idempotency/f12-acceptance-5');
    const divergence = goDivergenceOf(loaded);

    expect(divergence.editions).toEqual(goEditions);
    expect(divergence.expect.requests[0]?.headers).toEqual({
      'idempotency-key': { pattern: '^stainless-go-retry-' },
    });
    expect(divergence.expect.requests.slice(1)).toEqual(loaded.scenario.expect.requests.slice(1));
    expect(divergence.expect.outcomes).toEqual(loaded.scenario.expect.outcomes);
  });
});
